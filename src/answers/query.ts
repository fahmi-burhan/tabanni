/** Kueri baca soal-jawab untuk alat MCP search_answers dan get_answer. */
import type { DB } from "../db/connection.ts";
import type { TabanniStatus } from "../importer/book-metadata.ts";
import { NotFoundError } from "../library/library.ts";
import { CATEGORY_IDS_BY_NAME, searchInStages } from "../search/search.ts";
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
  /** Ada hanya bila soal-jawab ini tidak memuat semua kata kunci. */
  partial_match?: true;
}

function categoryNames(db: DB, ids: number[], table: string): Map<number, string[]> {
  const map = new Map<number, string[]>(ids.map((id) => [id, []]));
  if (ids.length === 0) return map;
  const rows = db
    .prepare(
      `SELECT ac.answer_id AS id, c.name FROM ${table} ac JOIN categories c ON c.id = ac.category_id
       WHERE ac.answer_id IN (${ids.map(() => "?").join(", ")}) ORDER BY c.name`,
    )
    .all(...ids) as { id: number; name: string }[];
  for (const r of rows) map.get(r.id)?.push(r.name);
  return map;
}

/** Nama kategori tiap soal-jawab, untuk sekumpulan id. */
export const categoriesOf = (db: DB, ids: number[]) => categoryNames(db, ids, "answer_categories");

/** Nama kategori yang diusulkan dan belum diputuskan admin. */
export const suggestionsOf = (db: DB, ids: number[]) =>
  categoryNames(db, ids, "(SELECT * FROM answer_category_suggestions WHERE is_rejected = 0)");

function statusFilter(statuses: TabanniStatus[] | undefined) {
  const list = statuses && statuses.length > 0 ? statuses : ["tabanni"];
  return { sql: `a.tabanni_status IN (${list.map(() => "?").join(", ")})`, params: list as unknown[] };
}

export function searchAnswers(db: DB, keywords: string, options: AnswerSearchOptions = {}): AnswerHit[] {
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
    sql += ` AND a.id IN (SELECT answer_id FROM answer_categories WHERE category_id IN (${CATEGORY_IDS_BY_NAME}))`;
    params.push(options.category);
  }
  if (options.sourceSection) {
    sql += " AND a.source_section = ?";
    params.push(options.sourceSection);
  }
  const stmt = db.prepare(
    `SELECT a.id, a.title, a.hijri_date, a.gregorian_date, a.tabanni_status, a.source_section, a.source_url,
              snippet(answers_fts, 0, '[', ']', ' … ', 64) AS snippet
       FROM answers_fts JOIN answers a ON a.id = answers_fts.rowid
       WHERE answers_fts MATCH ? AND ${sql}
       ORDER BY bm25(answers_fts)
       LIMIT ?`,
  );
  const rows = searchInStages(
    keywords,
    (query) => stmt.all(query, ...params, options.limit ?? 10) as Omit<AnswerHit, "categories">[],
  );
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

/**
 * Menambah dan/atau melepas kategori pada sekumpulan soal-jawab (diisi admin). Mengembalikan jumlah perubahan.
 * Kategori yang punya answer_status sekaligus menentukan status soal-jawab yang masih "undetermined".
 */
export function changeAnswerCategories(db: DB, ids: number[], change: { add?: number[]; remove?: number[] }): number {
  const add = db.prepare(
    `INSERT OR IGNORE INTO answer_categories (answer_id, category_id)
     SELECT a.id, c.id FROM answers a, categories c WHERE a.id = ? AND c.id = ?`,
  );
  const clearSuggestion = db.prepare("DELETE FROM answer_category_suggestions WHERE answer_id = ? AND category_id = ?");
  const applyStatus = db.prepare(
    `UPDATE answers SET tabanni_status = c.answer_status, updated_at = datetime('now')
     FROM categories c
     WHERE answers.id = ? AND c.id = ? AND c.answer_status IS NOT NULL AND answers.tabanni_status = 'undetermined'`,
  );
  const remove = db.prepare("DELETE FROM answer_categories WHERE answer_id = ? AND category_id = ?");
  return db.transaction(() => {
    let n = 0;
    for (const id of ids) {
      for (const c of change.add ?? []) {
        const { changes } = add.run(id, c);
        clearSuggestion.run(id, c);
        if (changes) applyStatus.run(id, c);
        n += changes;
      }
      for (const c of change.remove ?? []) n += remove.run(id, c).changes;
    }
    return n;
  })();
}

/** Menyetujui atau menolak usulan satu kategori. Tanpa ids: semua usulan kategori itu. Mengembalikan jumlah usulan. */
export function decideSuggestions(db: DB, categoryId: number, approve: boolean, ids?: number[]): number {
  return db.transaction(() => {
    const pending = (
      db
        .prepare("SELECT answer_id FROM answer_category_suggestions WHERE category_id = ? AND is_rejected = 0")
        .all(categoryId) as { answer_id: number }[]
    ).map((r) => r.answer_id);
    const wanted = ids ? new Set(ids) : null;
    const chosen = wanted ? pending.filter((id) => wanted.has(id)) : pending;
    if (approve) changeAnswerCategories(db, chosen, { add: [categoryId] });
    else {
      const reject = db.prepare("UPDATE answer_category_suggestions SET is_rejected = 1 WHERE answer_id = ? AND category_id = ?");
      for (const id of chosen) reject.run(id, categoryId);
    }
    return chosen.length;
  })();
}
