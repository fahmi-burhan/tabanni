/**
 * Mengunduh soal-jawab baru dari situs lalu memasukkannya ke database.
 * Pemakaian: npm run fetch:answers -- [--limit 20] [--delay 2000]
 */
import { parseArgs } from "node:util";
import { fetchAnswers } from "../answers/fetch.ts";
import { importAnswers } from "../answers/import-answers.ts";
import { loadIndex, saveSkipped } from "../answers/store.ts";
import { openDatabase } from "../db/connection.ts";

const { values } = parseArgs({
  options: {
    limit: { type: "string" },
    delay: { type: "string", default: "2000" },
  },
});

const report = await fetchAnswers({
  limit: values.limit ? Number(values.limit) : undefined,
  delayMs: Number(values.delay),
  log: (m) => console.log(m),
});
console.log(
  `\nUnduhan: ${report.downloaded} baru, ${report.alreadyStored} sudah ada, ${report.failed.length} gagal (dari ${report.indexCount} entri).`,
);

const db = openDatabase();
const result = importAnswers(db, loadIndex());
db.close();

const skipped = [
  ...report.failed.map((f) => ({ url: f.entry.url, title: f.entry.title, reason: `unduh gagal: ${f.reason}` })),
  ...result.skipped,
];
saveSkipped(skipped);
console.log(
  `Impor: ${result.imported} soal-jawab di database, ${result.skipped.length} tidak bisa diurai, ${result.missingRaw} belum diunduh.`,
);
if (skipped.length > 0) console.log("Daftar yang perlu ditangani manual: data/answers/skipped.json");
