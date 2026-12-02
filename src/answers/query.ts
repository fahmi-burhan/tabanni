/** Kueri baca soal-jawab untuk alat MCP search_answers dan get_answer. */
import type { DB } from "../db/connection.ts";
import type { TabanniStatus } from "../importer/book-metadata.ts";
import { NotFoundError } from "../library/library.ts";
import { buildQuery } from "../search/search.ts";
import type { SourceSection } from "./section.ts";

export interface AnswerSearchOptions {
  /** Bawaan: hanya soal-jawab berstatus tabanni (PRD §4.0). */
  tabanniStatus?: TabanniStatus[];
  yearFrom?: number;
  yearTo?: number;
  /** Nama kategori persis seperti di list_categories. */
  category?: string;
  sourceSection?: SourceSection;
  limit?: number;
}

export interface AnswerHit {
  id: number;
  title: string;
  hijri_date: string | null;
  gregorian_date: string | null;
  tabanni_status: TabanniStatus;
  source_section: SourceSection | null;
  categories: string[];
  source_url: string;
  snippet: string;
}

/** Nama kategori tiap soal-jawab, untuk sekumpulan id. */
export function categoriesOf(db: DB, ids: number[]): Map<number, string[]> {
  const map = new Map<number, string[]>(ids.map((id) => [id, []]));
  if (ids.length === 0) return map;
  const rows = db
    .prepare(
      `SELECT ac.answer_id AS id, c.name FROM answer_categories ac JOIN categories c ON c.id = ac.category_id
       WHERE ac.answer_id IN (${ids.map(() => "?").join(", ")}) ORDER BY c.name`,
    )
    .all(...ids) as { id: number; name: string }[];
  for (const r of rows) map.get(r.id)?.push(r.name);
  return map;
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
  if (options.category) {
    sql += ` AND a.id IN (SELECT ac.answer_id FROM answer_categories ac JOIN categories c ON c.id = ac.category_id
                          WHERE c.name = ?)`;
    params.push(options.category);
  }
  if (options.sourceSection) {
    sql += " AND a.source_section = ?";
    params.push(options.sourceSection);
  }
  const rows = db
    .prepare(
      `SELECT a.id, a.title, a.hijri_date, a.gregorian_date, a.tabanni_status, a.source_section, a.source_url,
              snippet(answers_fts, 0, '[', ']', ' … ', 64) AS snippet
       FROM answers_fts JOIN answers a ON a.id = answers_fts.rowid
       WHERE answers_fts MATCH ? AND ${sql}
       ORDER BY bm25(answers_fts)
       LIMIT ?`,
    )
    .all(query, ...params, options.limit ?? 10) as Omit<AnswerHit, "categories">[];
  const cats = categoriesOf(db, rows.map((r) => r.id));
  return rows.map((r) => ({ ...r, categories: cats.get(r.id) ?? [] }));
}

export interface Answer {
  id: number;
  title: string;
  hijri_date: string | null;
  gregorian_date: string | null;
  tabanni_status: TabanniStatus;
  source_section: SourceSection | null;
  categories: string[];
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
      `SELECT id, title, hijri_date, gregorian_date, tabanni_status, source_section, source_url, pdf_url, question, answer, text
       FROM answers WHERE id = ?`,
    )
    .get(id) as Omit<Answer, "citation_note" | "categories"> | undefined;
  if (!row) throw new NotFoundError(`Soal-jawab dengan id ${id} tidak ditemukan. Cari dulu dengan search_answers.`);
  return { ...row, categories: categoriesOf(db, [id]).get(id) ?? [], citation_note: CITATION_NOTE };
}

/** Mengubah status tabanni (diisi admin). Mengembalikan jumlah baris yang berubah. */
export function setAnswerStatus(db: DB, status: TabanniStatus, ids: number[] | "all"): number {
  if (ids === "all") {
    return db.prepare("UPDATE answers SET tabanni_status = ?, updated_at = datetime('now')").run(status).changes;
  }
  const stmt = db.prepare("UPDATE answers SET tabanni_status = ?, updated_at = datetime('now') WHERE id = ?");
  return db.transaction(() => ids.reduce((n, id) => n + stmt.run(status, id).changes, 0))();
}

/** Menambah dan/atau melepas kategori pada sekumpulan soal-jawab (diisi admin). Mengembalikan jumlah perubahan. */
export function changeAnswerCategories(db: DB, ids: number[], change: { add?: number[]; remove?: number[] }): number {
  const add = db.prepare(
    `INSERT OR IGNORE INTO answer_categories (answer_id, category_id)
     SELECT a.id, c.id FROM answers a, categories c WHERE a.id = ? AND c.id = ?`,
  );
  const remove = db.prepare("DELETE FROM answer_categories WHERE answer_id = ? AND category_id = ?");
  return db.transaction(() => {
    let n = 0;
    for (const id of ids) {
      for (const c of change.add ?? []) n += add.run(id, c).changes;
      for (const c of change.remove ?? []) n += remove.run(id, c).changes;
    }
    return n;
  })();
}
