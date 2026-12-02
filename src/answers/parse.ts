/**
 * Parser halaman soal-jawab di situs resmi (PRD §4.2).
 * Teks disimpan apa adanya: hanya tag HTML dan spasi berlebih yang dibuang.
 */
import * as cheerio from "cheerio";

export const SITE_BASE = "https://www.hizb-ut-tahrir.info";
export const INDEX_URL = `${SITE_BASE}/ar/index.php/ameer-hizb/ameer-cmo-site/19072.html`;

export interface IndexEntry {
  title: string;
  url: string;
  /** Baris tanggal di indeks, apa adanya (Hijriah dan Masehi). */
  dateText: string;
}

export interface ParsedAnswer {
  title: string;
  /** Seluruh isi artikel, satu paragraf per baris. */
  text: string;
  question: string | null;
  answer: string | null;
  hijriDate: string | null;
  /** Tanggal Masehi format YYYY-MM-DD, bila bisa dibaca. */
  gregorianDate: string | null;
  pdfUrl: string | null;
}

const clean = (s: string) => s.replace(/ /g, " ").replace(/\s+/g, " ").trim();

/** Membaca daftar entri dari halaman indeks. */
export function parseIndex(html: string): IndexEntry[] {
  const $ = cheerio.load(html);
  const entries: IndexEntry[] = [];
  const seen = new Set<string>();

  $(".itemFullText tr").each((_, tr) => {
    const href = $(tr).find("a[href]").first().attr("href");
    if (!href) return;
    const url = new URL(href, `${SITE_BASE}/`).toString();
    if (seen.has(url)) return;

    const lines = $(tr)
      .find("td")
      .first()
      .find("p, h1, h2, h3, h4, h5, h6")
      .map((_, el) => clean($(el).text()))
      .get()
      .filter((l) => l.length > 0);
    const title = lines.find((l) => l.includes("سؤال")) ?? lines[0];
    if (!title) return;
    const dateText = lines.find((l) => l !== title && /\d{4}/.test(l)) ?? "";

    seen.add(url);
    entries.push({ title, url, dateText });
  });
  return entries;
}

const MONTHS: Record<string, number> = {
  يناير: 1, فبراير: 2, مارس: 3, أبريل: 4, ابريل: 4, إبريل: 4, مايو: 5, يونيو: 6,
  يوليو: 7, أغسطس: 8, اغسطس: 8, سبتمبر: 9, أكتوبر: 10, اكتوبر: 10, نوفمبر: 11, ديسمبر: 12,
};

const pad = (n: number) => String(n).padStart(2, "0");

/** Membaca tanggal Masehi dari teks seperti "2026/01/25م" atau "25 كانون الثاني/يناير 2026م". */
export function parseGregorian(text: string): string | null {
  const numeric = /(\d{4})\/(\d{1,2})\/(\d{1,2})\s*م/.exec(text);
  if (numeric) return `${numeric[1]}-${pad(Number(numeric[2]))}-${pad(Number(numeric[3]))}`;
  const named = /(\d{1,2})\s+[^\d/]*?\/?\s*([؀-ۿ]+)\s+(\d{4})\s*م/.exec(text);
  if (named) {
    const month = MONTHS[named[2] ?? ""];
    if (month) return `${named[3]}-${pad(month)}-${pad(Number(named[1]))}`;
  }
  return null;
}

/** Membaca tanggal Hijriah, mis. "6 من شعبان 1447هـ". */
export function parseHijri(text: string): string | null {
  const m = /(\d{1,2}\s+(?:من\s+)?[؀-ۿ ]+?\s+14\d\d)\s*هـ/.exec(text);
  return m ? clean(m[1] ?? "") + "هـ" : null;
}

/** Membaca satu halaman soal-jawab. Mengembalikan null bila isi artikel tidak ditemukan. */
export function parseAnswerPage(html: string, url: string): ParsedAnswer | null {
  const $ = cheerio.load(html);
  const body = $(".itemFullText").first();
  if (body.length === 0) return null;

  const lines = body
    .find("p, h1, h2, h3, h4, h5, h6, li")
    .map((_, el) => clean($(el).text()))
    .get()
    .filter((l) => l.length > 0);
  if (lines.length === 0) return null;

  const title =
    clean($('meta[property="og:title"]').attr("content") ?? "") || clean($("title").text()) || (lines[0] ?? "");

  // Bagian السؤال / الجواب, bila penandanya ada sebagai baris tersendiri.
  const isMarker = (l: string, word: string) => new RegExp(`^${word}\\s*[:：]?$`).test(l);
  const qIdx = lines.findIndex((l) => isMarker(l, "السؤال"));
  const aIdx = lines.findIndex((l, i) => i > qIdx && isMarker(l, "الجواب"));
  const sigIdx = lines.findIndex((l, i) => i > aIdx && /^أخوكم/.test(l));
  const question = qIdx >= 0 && aIdx > qIdx ? lines.slice(qIdx + 1, aIdx).join("\n") : null;
  const answer = aIdx >= 0 ? lines.slice(aIdx + 1, sigIdx > aIdx ? sigIdx : undefined).join("\n") : null;

  // Tanggal biasanya ada di bagian tanda tangan (akhir artikel).
  const tail = lines.slice(sigIdx >= 0 ? sigIdx : Math.max(0, lines.length - 8)).join(" ");
  const head = lines.slice(0, 6).join(" ");

  // Lampiran PDF biasanya di luar isi artikel (daftar lampiran K2).
  const pdfHref = $('a[href$=".pdf"], a[href*="/download/"]').first().attr("href");

  return {
    title,
    text: lines.join("\n"),
    question: question || null,
    answer: answer || null,
    hijriDate: parseHijri(tail) ?? parseHijri(head),
    gregorianDate: parseGregorian(tail) ?? parseGregorian(head),
    pdfUrl: pdfHref ? new URL(pdfHref, url).toString() : null,
  };
}
