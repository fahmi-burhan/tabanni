/**
 * Mengurai HTML mentah yang sudah diunduh lalu memasukkannya ke tabel answers.
 * Impor ulang memperbarui isi tetapi TIDAK mengubah tabanni_status yang sudah diisi admin.
 */
import type { DB } from "../db/connection.ts";
import { normalize } from "../text/normalize.ts";
import { parseAnswerPage, parseGregorian, parseHijri, type IndexEntry } from "./parse.ts";
import { sourceSection } from "./section.ts";
import { loadRaw, type SkippedEntry } from "./store.ts";

export interface AnswersImportResult {
  imported: number;
  skipped: SkippedEntry[];
  missingRaw: number;
}

export function importAnswers(db: DB, entries: IndexEntry[]): AnswersImportResult {
  const upsert = db.prepare(
    `INSERT INTO answers (source_url, title, question, answer, text, search_text, hijri_date, gregorian_date,
                          index_date_text, pdf_url, source_section, fetched_at)
     VALUES (@source_url, @title, @question, @answer, @text, @search_text, @hijri_date, @gregorian_date,
             @index_date_text, @pdf_url, @source_section, datetime('now'))
     ON CONFLICT(source_url) DO UPDATE SET
       title = excluded.title, question = excluded.question, answer = excluded.answer, text = excluded.text,
       search_text = excluded.search_text, hijri_date = excluded.hijri_date, gregorian_date = excluded.gregorian_date,
       index_date_text = excluded.index_date_text, pdf_url = excluded.pdf_url,
       source_section = excluded.source_section, updated_at = datetime('now')`,
  );

  const result: AnswersImportResult = { imported: 0, skipped: [], missingRaw: 0 };
  const run = db.transaction(() => {
    for (const entry of entries) {
      const html = loadRaw(entry.url);
      if (html === null) {
        result.missingRaw++;
        continue;
      }
      const parsed = parseAnswerPage(html, entry.url);
      if (!parsed) {
        result.skipped.push({ url: entry.url, title: entry.title, reason: "isi artikel (.itemFullText) tidak ditemukan" });
        continue;
      }
      upsert.run({
        source_url: entry.url,
        title: parsed.title || entry.title,
        question: parsed.question,
        answer: parsed.answer,
        text: parsed.text,
        search_text: normalize(`${parsed.title}\n${parsed.text}`),
        hijri_date: parsed.hijriDate ?? parseHijri(entry.dateText),
        gregorian_date: parsed.gregorianDate ?? parseGregorian(entry.dateText),
        index_date_text: entry.dateText || null,
        pdf_url: parsed.pdfUrl,
        source_section: sourceSection(entry.url),
      });
      result.imported++;
    }
  });
  run();
  return result;
}
