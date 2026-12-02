/**
 * Mengurai ulang HTML soal-jawab yang sudah diunduh (tanpa mengunduh lagi) dan memperbarui database.
 * Status tabanni yang sudah diisi tidak berubah.
 * Pemakaian: npm run import:answers
 */
import { importAnswers } from "../answers/import-answers.ts";
import { loadIndex, saveSkipped } from "../answers/store.ts";
import { openDatabase } from "../db/connection.ts";

const entries = loadIndex();
if (entries.length === 0) {
  console.error("Belum ada data/answers/index.json. Jalankan dulu: npm run fetch:answers");
  process.exit(1);
}

const db = openDatabase();
const result = importAnswers(db, entries);
db.close();
saveSkipped(result.skipped);
console.log(
  `Impor: ${result.imported} soal-jawab, ${result.skipped.length} tidak bisa diurai, ${result.missingRaw} belum diunduh.`,
);
