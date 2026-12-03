/**
 * Mengambil soal-jawab baru dari situs ke database. Di VPS dijalankan cron seminggu sekali.
 * Pemakaian: npm run fetch:answers -- [--limit 20] [--delay 2000]
 */
import { setDefaultResultOrder } from "node:dns";
import { parseArgs } from "node:util";
import { fetchNewAnswers } from "../answers/fetch.ts";
import { openDatabase } from "../db/connection.ts";

// IPv6 di VPS tidak berfungsi; tanpa ini koneksi ke situs habis waktu.
setDefaultResultOrder("ipv4first");

const { values } = parseArgs({
  options: {
    limit: { type: "string" },
    delay: { type: "string", default: "2000" },
  },
});

console.log(new Date().toISOString());
const db = openDatabase();
try {
  const report = await fetchNewAnswers(db, {
    limit: values.limit ? Number(values.limit) : undefined,
    delayMs: Number(values.delay),
    log: (m) => console.log(m),
  });
  console.log(`${report.added} soal-jawab baru, ${report.failed.length} gagal (dari ${report.indexCount} entri di indeks).`);
} catch (err) {
  console.error("Pemeriksaan gagal:", err);
  process.exitCode = 1;
} finally {
  db.close();
}
