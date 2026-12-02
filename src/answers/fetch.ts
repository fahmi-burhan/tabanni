/**
 * Mengunduh indeks soal-jawab lalu halaman-halaman yang belum ada, satu per satu dengan jeda.
 * Bisa dijalankan ulang: halaman yang sudah tersimpan tidak diunduh lagi.
 */
import { setTimeout as sleep } from "node:timers/promises";
import { INDEX_URL, parseIndex, type IndexEntry } from "./parse.ts";
import { hasRaw, saveIndex, saveRaw } from "./store.ts";

const USER_AGENT = "tabanni-fetcher/0.1";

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
}

export interface FetchReport {
  indexCount: number;
  downloaded: number;
  alreadyStored: number;
  failed: Array<{ entry: IndexEntry; reason: string }>;
}

export async function fetchAnswers(options: FetchOptions = {}): Promise<FetchReport> {
  const log = options.log ?? (() => {});
  const delayMs = options.delayMs ?? 2000;

  const entries = parseIndex(await fetchHtml(INDEX_URL));
  if (entries.length === 0) throw new Error("Indeks kosong: struktur halaman indeks mungkin berubah.");
  saveIndex(entries);
  log(`Indeks: ${entries.length} entri.`);

  const pending = entries.filter((e) => !hasRaw(e.url));
  const batch = options.limit ? pending.slice(0, options.limit) : pending;
  const report: FetchReport = {
    indexCount: entries.length,
    downloaded: 0,
    alreadyStored: entries.length - pending.length,
    failed: [],
  };

  for (const [i, entry] of batch.entries()) {
    try {
      saveRaw(entry.url, await fetchHtml(entry.url));
      report.downloaded++;
      log(`[${i + 1}/${batch.length}] ${entry.title}`);
    } catch (err) {
      report.failed.push({ entry, reason: (err as Error).message });
      log(`[${i + 1}/${batch.length}] GAGAL ${entry.url}: ${(err as Error).message}`);
    }
    if (i < batch.length - 1) await sleep(delayMs);
  }
  return report;
}
