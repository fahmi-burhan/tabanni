/**
 * Memasukkan kitab dari folder <TABANNI_BOOKS_DIR>/<slug> (bawaan data/books) ke database.
 *   npm run import -- <slug> [--overwrite]
 *   npm run import -- --all --skip-existing   (kitab baru saja; dipakai sync:data di VPS)
 */
import { existsSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { databasePath, openDatabase } from "../db/connection.ts";
import { importBook } from "../importer/import-book.ts";

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    overwrite: { type: "boolean", default: false },
    all: { type: "boolean", default: false },
    "skip-existing": { type: "boolean", default: false },
  },
});

const booksDir = resolve(import.meta.dirname, "..", "..", process.env.TABANNI_BOOKS_DIR ?? "data/books");
const slugs = values.all
  ? readdirSync(booksDir).filter((s) => existsSync(join(booksDir, s, "book.json")))
  : positionals.slice(0, 1);
if (slugs.length === 0) {
  console.error("Pemakaian: npm run import -- <slug> [--overwrite] | --all [--skip-existing]");
  process.exit(1);
}

const db = openDatabase();
try {
  for (const slug of slugs) {
    const exists = db
      .prepare(
        `SELECT 1 FROM books b JOIN editions e ON e.book_id = b.id AND e.is_active = 1
         JOIN pages p ON p.edition_id = e.id WHERE b.slug = ? LIMIT 1`,
      )
      .get(slug);
    if (exists && values["skip-existing"]) {
      console.log(`${slug}: sudah ada, dilewati.`);
      continue;
    }
    try {
      const r = importBook(db, join(booksDir, slug), { overwrite: values.overwrite });
      console.log(
        `${r.slug}: ${r.pageCount} halaman, ${r.chapterCount} bab, ${r.unreviewedCount} belum dikoreksi -> ${databasePath()}`,
      );
    } catch (err) {
      console.error(`${slug}: ${(err as Error).message}`);
      process.exitCode = 1;
    }
  }
} finally {
  db.close();
}
