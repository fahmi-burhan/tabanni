import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import Database from "better-sqlite3";
import { SKEMA } from "./skema.ts";

export type DB = Database.Database;

/** Lokasi database: env TABANNI_DB, atau data/tabanni.db. */
export function pathDatabase(): string {
  return process.env.TABANNI_DB ?? "data/tabanni.db";
}

/** Membuka database (":memory:" untuk tes) dan memastikan skema terpasang. */
export function bukaDatabase(path = pathDatabase()): DB {
  if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
  const db = new Database(path);
  db.pragma("journal_mode = WAL");
  db.pragma("foreign_keys = ON");
  db.exec(SKEMA);
  return db;
}
