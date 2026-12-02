/**
 * Penyimpanan lokal hasil unduhan soal-jawab: data/answers/ (tidak di-commit).
 * - index.json      : entri dari halaman indeks
 * - raw/<key>.html.gz : HTML mentah tiap halaman (dikompres), supaya bisa diurai ulang tanpa mengunduh lagi
 * - skipped.json    : entri yang gagal diunduh atau diurai, untuk ditangani manual
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { gunzipSync, gzipSync } from "node:zlib";
import type { IndexEntry } from "./parse.ts";

const PROJECT_ROOT = resolve(import.meta.dirname, "..", "..");

export function answersDir(): string {
  return resolve(PROJECT_ROOT, process.env.TABANNI_ANSWERS_DIR ?? "data/answers");
}

/** Kunci file dari URL: host + nomor artikel, mis. www.hizb-ut-tahrir.info_107311. */
export function keyFromUrl(url: string): string {
  const u = new URL(url);
  const id = /(\d+)\.html?$/.exec(u.pathname)?.[1] ?? u.pathname.replace(/[^a-z0-9]+/gi, "-");
  return `${u.host}_${id}`;
}

const rawPath = (url: string) => join(answersDir(), "raw", `${keyFromUrl(url)}.html.gz`);

export function hasRaw(url: string): boolean {
  return existsSync(rawPath(url));
}

export function saveRaw(url: string, html: string): void {
  const p = rawPath(url);
  mkdirSync(dirname(p), { recursive: true });
  writeFileSync(p, gzipSync(html));
}

export function loadRaw(url: string): string | null {
  const p = rawPath(url);
  return existsSync(p) ? gunzipSync(readFileSync(p)).toString("utf8") : null;
}

function readJson<T>(name: string, fallback: T): T {
  const p = join(answersDir(), name);
  return existsSync(p) ? (JSON.parse(readFileSync(p, "utf8")) as T) : fallback;
}

function writeJson(name: string, data: unknown): void {
  mkdirSync(answersDir(), { recursive: true });
  writeFileSync(join(answersDir(), name), JSON.stringify(data, null, 2) + "\n");
}

export const loadIndex = () => readJson<IndexEntry[]>("index.json", []);
export const saveIndex = (entries: IndexEntry[]) => writeJson("index.json", entries);

export interface SkippedEntry {
  url: string;
  title: string;
  reason: string;
}
export const loadSkipped = () => readJson<SkippedEntry[]>("skipped.json", []);
export const saveSkipped = (entries: SkippedEntry[]) => writeJson("skipped.json", entries);
