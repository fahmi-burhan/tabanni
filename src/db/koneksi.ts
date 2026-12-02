import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import Database from "better-sqlite3";
import { SKEMA } from "./skema.ts";

export type DB = Database.Database;

/** Akar repo, dihitung dari lokasi file ini (src/db/), bukan dari folder kerja. */
const AKAR_PROYEK = resolve(import.meta.dirname, "..", "..");

/**
 * Lokasi database: env TABANNI_DB, atau data/tabanni.db di akar repo.
 * Tidak bergantung pada folder kerja, karena klien MCP (mis. Claude Desktop)
 * menjalankan server dari folder yang tidak bisa ditebak.
 */
export function pathDatabase(): string {
  return resolve(AKAR_PROYEK, process.env.TABANNI_DB ?? "data/tabanni.db");
}

/** Membuka database untuk ditulis (":memory:" untuk tes) dan memastikan skema terpasang. */
export function bukaDatabase(path = pathDatabase()): DB {
  if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
  const db = new Database(path);
  db.pragma("journal_mode = WAL");
  db.pragma("foreign_keys = ON");
  db.exec(SKEMA);
  return db;
}

/** Membuka database yang sudah ada hanya untuk dibaca (dipakai server MCP). */
export function bukaDatabaseBaca(path = pathDatabase()): DB {
  return new Database(path, { readonly: true, fileMustExist: true });
}
