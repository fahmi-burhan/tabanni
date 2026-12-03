import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import Database from "better-sqlite3";
import { sourceSection } from "../answers/section.ts";
import { SCHEMA } from "./schema.ts";

export type DB = Database.Database;

/** Akar repo, dihitung dari lokasi file ini (src/db/), bukan dari folder kerja. */
const PROJECT_ROOT = resolve(import.meta.dirname, "..", "..");

/**
 * Lokasi database: env TABANNI_DB, atau data/tabanni.db di akar repo.
 * Tidak bergantung pada folder kerja, karena klien MCP (mis. Claude Desktop)
 * menjalankan server dari folder yang tidak bisa ditebak.
 */
export function databasePath(): string {
  return resolve(PROJECT_ROOT, process.env.TABANNI_DB ?? "data/tabanni.db");
}

/** Membuka database untuk ditulis (":memory:" untuk tes) dan memastikan skema terpasang. */
export function openDatabase(path = databasePath()): DB {
  if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
  const db = new Database(path);
  db.pragma("journal_mode = WAL");
  db.pragma("foreign_keys = ON");
  db.exec(SCHEMA);
  migrate(db);
  return db;
}

/** Perubahan skema untuk database yang dibuat versi lama (CREATE IF NOT EXISTS tidak menambah kolom). */
function migrate(db: DB): void {
  const addColumn = (table: string, column: string, type: string) => {
    const columns = (db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]).map((c) => c.name);
    if (!columns.includes(column)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`);
  };
  addColumn("categories", "parent_id", "INTEGER REFERENCES categories(id) ON DELETE SET NULL");
  addColumn("categories", "answer_status", "TEXT");
  addColumn("answers", "source_section", "TEXT");
  db.exec("CREATE INDEX IF NOT EXISTS answers_section_idx ON answers(source_section)");
  const missing = db.prepare("SELECT id, source_url FROM answers WHERE source_section IS NULL").all() as {
    id: number;
    source_url: string;
  }[];
  if (missing.length > 0) {
    const set = db.prepare("UPDATE answers SET source_section = ? WHERE id = ?");
    db.transaction(() => missing.forEach((r) => set.run(sourceSection(r.source_url), r.id)))();
  }
}

/** Membuka database yang sudah ada hanya untuk dibaca (dipakai server MCP). */
export function openDatabaseReadonly(path = databasePath()): DB {
  return new Database(path, { readonly: true, fileMustExist: true });
}
