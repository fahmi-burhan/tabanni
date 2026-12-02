/** Kueri baca soal-jawab untuk alat MCP search_answers dan get_answer. */
import type { DB } from "../db/connection.ts";
import type { TabanniStatus } from "../importer/book-metadata.ts";
import { NotFoundError } from "../library/library.ts";
import { buildQuery } from "../search/search.ts";

export interface AnswerSearchOptions {
  /** Bawaan: hanya soal-jawab berstatus tabanni (PRD §4.0). */
  tabanniStatus?: TabanniStatus[];
  yearFrom?: number;
  yearTo?: number;
  limit?: number;
}

export interface AnswerHit {
  id: number;
  title: string;
  hijri_date: string | null;
  gregorian_date: string | null;
  tabanni_status: TabanniStatus;
  source_url: string;
  snippet: string;
}

function statusFilter(statuses: TabanniStatus[] | undefined) {
  const list = statuses && statuses.length > 0 ? statuses : ["tabanni"];
  return { sql: `a.tabanni_status IN (${list.map(() => "?").join(", ")})`, params: list as unknown[] };
}

export function searchAnswers(db: DB, keywords: string, options: AnswerSearchOptions = {}): AnswerHit[] {
  const query = buildQuery(keywords);
  if (!query) return [];
  const status = statusFilter(options.tabanniStatus);
  let sql = status.sql;
  const params = [...status.params];
  if (options.yearFrom) {
    sql += " AND a.gregorian_date >= ?";
    params.push(`${options.yearFrom}-01-01`);
  }
  if (options.yearTo) {
    sql += " AND a.gregorian_date <= ?";
    params.push(`${options.yearTo}-12-31`);
  }
  return db
    .prepare(
      `SELECT a.id, a.title, a.hijri_date, a.gregorian_date, a.tabanni_status, a.source_url,
              snippet(answers_fts, 0, '[', ']', ' … ', 64) AS snippet
       FROM answers_fts JOIN answers a ON a.id = answers_fts.rowid
       WHERE answers_fts MATCH ? AND ${sql}
       ORDER BY bm25(answers_fts)
       LIMIT ?`,
    )
    .all(query, ...params, options.limit ?? 10) as AnswerHit[];
}

export interface Answer {
  id: number;
  title: string;
  hijri_date: string | null;
  gregorian_date: string | null;
  tabanni_status: TabanniStatus;
  source_url: string;
  pdf_url: string | null;
  question: string | null;
  answer: string | null;
  text: string;
  citation_note: string;
}

const CITATION_NOTE =
  "Ketentuan sumber: boleh dikutip asal teksnya utuh, tidak dipotong atau diubah, dan sumbernya (source_url) disebutkan.";

export function getAnswer(db: DB, id: number): Answer {
  const row = db
    .prepare(
      `SELECT id, title, hijri_date, gregorian_date, tabanni_status, source_url, pdf_url, question, answer, text
       FROM answers WHERE id = ?`,
    )
    .get(id) as Omit<Answer, "citation_note"> | undefined;
  if (!row) throw new NotFoundError(`Soal-jawab dengan id ${id} tidak ditemukan. Cari dulu dengan search_answers.`);
  return { ...row, citation_note: CITATION_NOTE };
}

/** Mengubah status tabanni (diisi admin). Mengembalikan jumlah baris yang berubah. */
export function setAnswerStatus(db: DB, status: TabanniStatus, ids: number[] | "all"): number {
  if (ids === "all") {
    return db.prepare("UPDATE answers SET tabanni_status = ?, updated_at = datetime('now')").run(status).changes;
  }
  const stmt = db.prepare("UPDATE answers SET tabanni_status = ?, updated_at = datetime('now') WHERE id = ?");
  return db.transaction(() => ids.reduce((n, id) => n + stmt.run(status, id).changes, 0))();
}
