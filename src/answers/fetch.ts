/**
 * Mengambil soal-jawab baru dari situs: membaca indeks, lalu mengunduh halaman yang belum ada di database
 * satu per satu dengan jeda. Soal-jawab yang sudah ada tidak diunduh ulang dan tidak diubah.
 */
import { setTimeout as sleep } from "node:timers/promises";
import type { DB } from "../db/connection.ts";
import { importAnswers } from "./import-answers.ts";
import { INDEX_URL, parseAnswerPage, parseIndex, type IndexEntry } from "./parse.ts";
import { loadSkipped, saveIndex, saveRaw, saveSkipped, type SkippedEntry } from "./store.ts";

const USER_AGENT = "tabanni-fetcher/0.1";
/** Halaman yang gagal sebanyak ini (satu percobaan per pemeriksaan) tidak dicoba lagi. */
const MAX_ATTEMPTS = 3;
/** Soal-jawab dari bagian politik situs diusulkan masuk kategori ini (menunggu persetujuan admin). */
const POLITICAL_CATEGORY = "political analysis";

export async function fetchHtml(url: string): Promise<string> {
  const res = await fetch(url, { headers: { "User-Agent": USER_AGENT }, signal: AbortSignal.timeout(60_000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return await res.text();
}

export interface FetchOptions {
  /** Jumlah maksimum halaman baru yang diunduh dalam satu kali jalan. */
  limit?: number;
  /** Jeda antarunduhan dalam milidetik (bawaan 2000). */
  delayMs?: number;
  log?: (message: string) => void;
  /** Pengunduh halaman; diganti saat tes. */
  download?: (url: string) => Promise<string>;
}

export interface FetchReport {
  indexCount: number;
  added: number;
  failed: SkippedEntry[];
}

/** Memeriksa situs dan mencatat hasilnya (juga bila gagal) di tabel answer_checks, untuk ditampilkan di panel. */
export async function fetchNewAnswers(db: DB, options: FetchOptions = {}): Promise<FetchReport> {
  const record = db.prepare("INSERT INTO answer_checks (added, failed, error) VALUES (?, ?, ?)");
  try {
    const report = await run(db, options);
    record.run(report.added, report.failed.length, null);
    return report;
  } catch (err) {
    record.run(0, 0, (err as Error).message);
    throw err;
  }
}

async function run(db: DB, { limit, delayMs = 2000, log = () => {}, download = fetchHtml }: FetchOptions): Promise<FetchReport> {
  const entries = parseIndex(await download(INDEX_URL));
  if (entries.length === 0) throw new Error("Indeks kosong: struktur halaman indeks mungkin berubah.");
  saveIndex(entries);

  const known = new Set(db.prepare("SELECT source_url FROM answers").pluck().all());
  const skipped = new Map(loadSkipped().map((s) => [s.url, s]));
  // Catatan lama tanpa attempts sudah diperiksa manual, jadi dianggap final.
  const attempts = (url: string) => (skipped.has(url) ? (skipped.get(url)!.attempts ?? MAX_ATTEMPTS) : 0);
  const pending = entries.filter((e) => !known.has(e.url) && attempts(e.url) < MAX_ATTEMPTS).slice(0, limit);
  log(`Indeks: ${entries.length} entri, ${pending.length} perlu diunduh.`);

  const downloaded: IndexEntry[] = [];
  const failed: SkippedEntry[] = [];
  for (const [i, entry] of pending.entries()) {
    if (i > 0) await sleep(delayMs);
    try {
      const html = await download(entry.url);
      if (!parseAnswerPage(html, entry.url)) throw new Error("isi artikel (.itemFullText) tidak ditemukan");
      saveRaw(entry.url, html);
      downloaded.push(entry);
      skipped.delete(entry.url);
      log(`[${i + 1}/${pending.length}] ${entry.title}`);
    } catch (err) {
      const failure = { url: entry.url, title: entry.title, reason: (err as Error).message, attempts: attempts(entry.url) + 1 };
      failed.push(failure);
      skipped.set(entry.url, failure);
      log(`[${i + 1}/${pending.length}] GAGAL ${entry.url}: ${failure.reason}`);
    }
  }
  saveSkipped([...skipped.values()]);

  const { imported } = importAnswers(db, downloaded);
  const suggest = db.prepare(
    `INSERT OR IGNORE INTO answer_category_suggestions (answer_id, category_id)
     SELECT a.id, c.id FROM answers a, categories c
     WHERE a.source_url = ? AND a.source_section = 'political' AND c.name = ?`,
  );
  for (const entry of downloaded) suggest.run(entry.url, POLITICAL_CATEGORY);
  return { indexCount: entries.length, added: imported, failed };
}
