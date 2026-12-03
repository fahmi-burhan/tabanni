/**
 * Akses MCP jarak jauh (PRD §8): token per orang, kuota harian, dan log pemakaian.
 * Disimpan di database terpisah (access.db), supaya database konten bisa diganti
 * saat sinkronisasi tanpa menghapus token dan log.
 */
import { createHash, randomBytes } from "node:crypto";
import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import Database from "better-sqlite3";
import { SESSION_SCHEMA } from "../admin/auth.ts";
import type { DB } from "../db/connection.ts";

const PROJECT_ROOT = resolve(import.meta.dirname, "..", "..");

export const DEFAULT_DAILY_QUOTA = 300;

const ACCESS_SCHEMA = `
CREATE TABLE IF NOT EXISTS access_tokens (
  id          INTEGER PRIMARY KEY,
  name        TEXT NOT NULL,
  token_hash  TEXT NOT NULL UNIQUE,
  daily_quota INTEGER NOT NULL DEFAULT ${DEFAULT_DAILY_QUOTA} CHECK (daily_quota >= 0),
  is_active   INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  created_at  TEXT NOT NULL DEFAULT (datetime('now')),
  revoked_at  TEXT
);

CREATE TABLE IF NOT EXISTS access_logs (
  id         INTEGER PRIMARY KEY,
  token_id   INTEGER NOT NULL REFERENCES access_tokens(id),
  tool       TEXT NOT NULL,
  args       TEXT,
  status     TEXT NOT NULL CHECK (status IN ('ok', 'error', 'quota_exceeded')),
  result_count INTEGER,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS access_logs_token_time_idx ON access_logs(token_id, created_at);
`;

export function accessDatabasePath(): string {
  return resolve(PROJECT_ROOT, process.env.TABANNI_ACCESS_DB ?? "data/access.db");
}

export function openAccessDatabase(path = accessDatabasePath()): DB {
  if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
  const db = new Database(path);
  db.pragma("journal_mode = WAL");
  db.pragma("foreign_keys = ON");
  db.exec(ACCESS_SCHEMA);
  db.exec(SESSION_SCHEMA);
  const columns = (db.prepare("PRAGMA table_info(access_logs)").all() as { name: string }[]).map((c) => c.name);
  if (!columns.includes("result_count")) db.exec("ALTER TABLE access_logs ADD COLUMN result_count INTEGER");
  return db;
}

const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

export interface AccessToken {
  id: number;
  name: string;
  daily_quota: number;
  is_active: number;
  created_at: string;
  revoked_at: string | null;
}

/** Membuat token baru. Nilai token hanya dikembalikan sekali dan tidak disimpan. */
export function createToken(db: DB, name: string, dailyQuota = DEFAULT_DAILY_QUOTA): { id: number; token: string } {
  const token = `tbn_${randomBytes(24).toString("base64url")}`;
  const info = db
    .prepare("INSERT INTO access_tokens (name, token_hash, daily_quota) VALUES (?, ?, ?)")
    .run(name, hashToken(token), dailyQuota);
  return { id: Number(info.lastInsertRowid), token };
}

/** Mengembalikan pemilik token yang aktif, atau null. */
export function verifyToken(db: DB, token: string): AccessToken | null {
  if (!/^tbn_[A-Za-z0-9_-]{20,}$/.test(token)) return null;
  const row = db
    .prepare("SELECT id, name, daily_quota, is_active, created_at, revoked_at FROM access_tokens WHERE token_hash = ?")
    .get(hashToken(token)) as AccessToken | undefined;
  return row && row.is_active === 1 ? row : null;
}

export interface TokenSummary extends AccessToken {
  calls_today: number;
  calls_total: number;
  last_used_at: string | null;
}

export function listTokens(db: DB): TokenSummary[] {
  return db
    .prepare(
      `SELECT t.id, t.name, t.daily_quota, t.is_active, t.created_at, t.revoked_at,
              (SELECT COUNT(*) FROM access_logs l
               WHERE l.token_id = t.id AND l.created_at >= date('now') AND l.status <> 'quota_exceeded') AS calls_today,
              (SELECT COUNT(*) FROM access_logs l WHERE l.token_id = t.id) AS calls_total,
              (SELECT MAX(created_at) FROM access_logs l WHERE l.token_id = t.id) AS last_used_at
       FROM access_tokens t ORDER BY t.id`,
    )
    .all() as TokenSummary[];
}

export function revokeToken(db: DB, id: number): boolean {
  return (
    db.prepare("UPDATE access_tokens SET is_active = 0, revoked_at = datetime('now') WHERE id = ? AND is_active = 1").run(id)
      .changes > 0
  );
}

/** Mengganti token: token lama dicabut, token baru dibuat dengan nama dan kuota yang sama. */
export function rotateToken(db: DB, id: number): { id: number; token: string } | null {
  return db.transaction(() => {
    const old = db.prepare("SELECT name, daily_quota FROM access_tokens WHERE id = ? AND is_active = 1").get(id) as
      | { name: string; daily_quota: number }
      | undefined;
    if (!old) return null;
    revokeToken(db, id);
    return createToken(db, old.name, old.daily_quota);
  })();
}

export interface AccessLogRow {
  id: number;
  token_id: number;
  token_name: string;
  tool: string;
  args: string | null;
  status: "ok" | "error" | "quota_exceeded";
  /** Jumlah hasil pencarian; null untuk alat selain pencarian dan log lama. */
  result_count: number | null;
  created_at: string;
}

export function listLogs(
  db: DB,
  opts: { tokenId?: number; status?: AccessLogRow["status"] | "empty"; page?: number; perPage?: number } = {},
): { items: AccessLogRow[]; total: number; page: number; per_page: number } {
  const perPage = Math.min(Math.max(opts.perPage ?? 50, 1), 200);
  const page = Math.max(opts.page ?? 1, 1);
  const where: string[] = [];
  const params: unknown[] = [];
  if (opts.tokenId) {
    where.push("l.token_id = ?");
    params.push(opts.tokenId);
  }
  if (opts.status === "empty") where.push("l.result_count = 0");
  else if (opts.status) {
    where.push("l.status = ?");
    params.push(opts.status);
  }
  const w = where.length ? `WHERE ${where.join(" AND ")}` : "";
  const total = (db.prepare(`SELECT COUNT(*) AS n FROM access_logs l ${w}`).get(...params) as { n: number }).n;
  const items = db
    .prepare(
      `SELECT l.id, l.token_id, t.name AS token_name, l.tool, l.args, l.status, l.result_count, l.created_at
       FROM access_logs l JOIN access_tokens t ON t.id = l.token_id ${w}
       ORDER BY l.id DESC LIMIT ? OFFSET ?`,
    )
    .all(...params, perPage, (page - 1) * perPage) as AccessLogRow[];
  return { items, total, page, per_page: perPage };
}

export function setQuota(db: DB, id: number, dailyQuota: number): boolean {
  return db.prepare("UPDATE access_tokens SET daily_quota = ? WHERE id = ?").run(dailyQuota, id).changes > 0;
}

/** Jumlah panggilan alat hari ini (UTC) yang dihitung ke kuota. */
export function callsToday(db: DB, tokenId: number): number {
  return (
    db
      .prepare(
        "SELECT COUNT(*) AS n FROM access_logs WHERE token_id = ? AND created_at >= date('now') AND status <> 'quota_exceeded'",
      )
      .get(tokenId) as { n: number }
  ).n;
}

export function logCall(
  db: DB,
  tokenId: number,
  tool: string,
  args: unknown,
  status: "ok" | "error" | "quota_exceeded",
  resultCount: number | null = null,
): void {
  const summary = args === undefined ? null : JSON.stringify(args).slice(0, 300);
  db.prepare("INSERT INTO access_logs (token_id, tool, args, status, result_count) VALUES (?, ?, ?, ?, ?)").run(
    tokenId,
    tool,
    summary,
    status,
    resultCount,
  );
}
