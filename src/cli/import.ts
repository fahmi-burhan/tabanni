import { join } from "node:path";
import { parseArgs } from "node:util";
import { databasePath, openDatabase } from "../db/connection.ts";
import { importBook } from "../importer/import-book.ts";

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { overwrite: { type: "boolean", default: false } },
});

const slug = positionals[0];
if (!slug) {
  console.error("Pemakaian: npm run import -- <slug> [--overwrite]");
  process.exit(1);
}

const db = openDatabase();
try {
  const r = importBook(db, join("data", "books", slug), { overwrite: values.overwrite });
  console.log(
    `${r.slug}: ${r.pageCount} halaman, ${r.chapterCount} bab, ${r.unreviewedCount} belum dikoreksi -> ${databasePath()}`,
  );
} catch (err) {
  console.error((err as Error).message);
  process.exitCode = 1;
} finally {
  db.close();
}
