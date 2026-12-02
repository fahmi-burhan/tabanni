/**
 * Login admin (PRD §9): satu akun, hash password di env, sesi di access.db.
 * Hash memakai scrypt bawaan Node supaya tidak butuh modul native tambahan.
 */
import { createHash, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import type { DB } from "../db/connection.ts";

const SCRYPT = { N: 16384, r: 8, p: 1, keylen: 32 } as const;
export const SESSION_TTL_DAYS = 7;

/** Format: scrypt$N$r$p$saltBase64$hashBase64 */
export function hashPassword(password: string): string {
  const salt = randomBytes(16);
  const hash = scryptSync(password, salt, SCRYPT.keylen, { N: SCRYPT.N, r: SCRYPT.r, p: SCRYPT.p });
  return ["scrypt", SCRYPT.N, SCRYPT.r, SCRYPT.p, salt.toString("base64"), hash.toString("base64")].join("$");
}

export function verifyPassword(password: string, stored: string): boolean {
  const parts = stored.split("$");
  if (parts.length !== 6 || parts[0] !== "scrypt") return false;
  const [, n, r, p, saltB64, hashB64] = parts as [string, string, string, string, string, string];
  const expected = Buffer.from(hashB64, "base64");
  const actual = scryptSync(password, Buffer.from(saltB64, "base64"), expected.length, {
    N: Number(n),
    r: Number(r),
    p: Number(p),
  });
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

/** Perbandingan username yang tidak membocorkan panjang lewat waktu. */
export function safeEqual(a: string, b: string): boolean {
  const ha = createHash("sha256").update(a).digest();
  const hb = createHash("sha256").update(b).digest();
  return timingSafeEqual(ha, hb);
}

export const SESSION_SCHEMA = `
CREATE TABLE IF NOT EXISTS admin_sessions (
  id_hash      TEXT PRIMARY KEY,
  created_at   TEXT NOT NULL DEFAULT (datetime('now')),
  expires_at   TEXT NOT NULL,
  last_seen_at TEXT NOT NULL DEFAULT (datetime('now'))
);
`;

const sha = (s: string) => createHash("sha256").update(s).digest("hex");

export function createSession(db: DB): string {
  const id = randomBytes(32).toString("base64url");
  db.prepare(`INSERT INTO admin_sessions (id_hash, expires_at) VALUES (?, datetime('now', '+${SESSION_TTL_DAYS} days'))`).run(
    sha(id),
  );
  db.prepare("DELETE FROM admin_sessions WHERE expires_at < datetime('now')").run();
  return id;
}

export function checkSession(db: DB, id: string | undefined): boolean {
  if (!id) return false;
  const changed = db
    .prepare("UPDATE admin_sessions SET last_seen_at = datetime('now') WHERE id_hash = ? AND expires_at > datetime('now')")
    .run(sha(id)).changes;
  return changed > 0;
}

export function deleteSession(db: DB, id: string | undefined): void {
  if (id) db.prepare("DELETE FROM admin_sessions WHERE id_hash = ?").run(sha(id));
}

/** Pembatas percobaan login per IP: maksimal `limit` gagal dalam `windowMs`. */
export class LoginLimiter {
  private failures = new Map<string, number[]>();
  private readonly limit: number;
  private readonly windowMs: number;

  constructor(limit = 5, windowMs = 15 * 60 * 1000) {
    this.limit = limit;
    this.windowMs = windowMs;
  }

  private recent(ip: string, now: number): number[] {
    const list = (this.failures.get(ip) ?? []).filter((t) => now - t < this.windowMs);
    this.failures.set(ip, list);
    return list;
  }

  /** Detik tunggu bila sedang dikunci, atau 0. */
  retryAfter(ip: string, now = Date.now()): number {
    const list = this.recent(ip, now);
    if (list.length < this.limit) return 0;
    return Math.ceil((this.windowMs - (now - (list[0] ?? now))) / 1000);
  }

  fail(ip: string, now = Date.now()): void {
    this.recent(ip, now).push(now);
  }

  succeed(ip: string): void {
    this.failures.delete(ip);
  }
}
