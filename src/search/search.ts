import type { DB } from "../db/connection.ts";
import type { TabanniStatus, BookType } from "../importer/book-metadata.ts";
import { normalize } from "../text/normalize.ts";

export interface BookFilter {
  /** Bawaan: hanya sumber berstatus tabanni (PRD §4.0). */
  tabanniStatus?: TabanniStatus[];
  book?: string;
  category?: string;
  type?: BookType;
}

export interface SearchOptions extends BookFilter {
  limit?: number;
}

export interface SearchHit {
  book: string;
  title: string;
  type: BookType;
  tabanni_status: TabanniStatus;
  pdf_page: number;
  printed_page: string | null;
  review_status: string;
  snippet: string;
  /** Ada hanya bila halaman ini tidak memuat semua kata kunci. */
  partial_match?: true;
}

/**
 * Menyusun kueri FTS5 dari kata kunci Arab.
 * Setiap kata menjadi frasa terpisah (semuanya wajib ada). Tokenizer trigram
 * butuh minimal 3 huruf, jadi kata yang lebih pendek dibuang.
 */
export function buildQuery(keywords: string): string | null {
  const words = searchWords(keywords);
  return words.length === 0 ? null : words.map((w) => `"${w}"`).join(" ");
}

function searchWords(keywords: string): string[] {
  return normalize(keywords)
    .split(" ")
    .map((w) => w.replace(/[^\p{L}\p{N}]/gu, ""))
    .filter((w) => [...w].length >= 3);
}

/** Membuang "ال" beserta imbuhan di depannya (وال، بال، لل, …), asal sisanya masih 3 huruf. */
function withoutArticle(word: string): string {
  const stem = word.replace(/^(?:[وف]?لل|[وف]?[بك]?ال)/u, "");
  return [...stem].length >= 3 ? stem : word;
}

/**
 * Menjalankan pencarian dari yang paling ketat, berhenti di tahap pertama yang ada hasilnya:
 * 1. semua kata persis; 2. semua kata tanpa "ال"; 3. sebagian kata saja (ditandai partial_match).
 */
export function searchInStages<T extends object>(
  keywords: string,
  run: (query: string) => T[],
): (T & { partial_match?: true })[] {
  const words = searchWords(keywords);
  if (words.length === 0) return [];
  const stems = [...new Set(words.map(withoutArticle))];
  const all = (list: string[]) => list.map((w) => `"${w}"`).join(" ");
  for (const query of new Set([all(words), all(stems)])) {
    const rows = run(query);
    if (rows.length > 0) return rows;
  }
  if (stems.length === 1) return [];
  return run(stems.map((w) => `"${w}"`).join(" OR ")).map((r) => ({ ...r, partial_match: true as const }));
}

/** Kategori yang cocok dengan sebuah nama, termasuk anak-anaknya (satu parameter: nama). */
export const CATEGORY_IDS_BY_NAME = `SELECT c.id FROM categories c LEFT JOIN categories parent ON parent.id = c.parent_id
  WHERE ? IN (c.name, parent.name)`;

/** Potongan WHERE untuk filter kitab (alias tabel kitab: b). */
export function bookFilterSql(filter: BookFilter): { sql: string; params: unknown[] } {
  const statuses = filter.tabanniStatus && filter.tabanniStatus.length > 0 ? filter.tabanniStatus : ["tabanni"];
  let sql = `b.tabanni_status IN (${statuses.map(() => "?").join(", ")})`;
  const params: unknown[] = [...statuses];
  if (filter.book) {
    sql += " AND b.slug = ?";
    params.push(filter.book);
  }
  if (filter.type) {
    sql += " AND b.type = ?";
    params.push(filter.type);
  }
  if (filter.category) {
    sql += ` AND EXISTS (SELECT 1 FROM book_categories bc
                         WHERE bc.book_id = b.id AND bc.category_id IN (${CATEGORY_IDS_BY_NAME}))`;
    params.push(filter.category);
  }
  return { sql, params };
}

export function search(db: DB, keywords: string, options: SearchOptions = {}): SearchHit[] {
  const filter = bookFilterSql(options);
  const stmt = db.prepare(
    `SELECT b.slug AS book, b.title, b.type, b.tabanni_status,
              p.pdf_page, p.printed_page, p.review_status,
              snippet(pages_fts, 0, '[', ']', ' … ', 64) AS snippet
       FROM pages_fts
       JOIN pages p ON p.id = pages_fts.rowid
       JOIN editions e ON e.id = p.edition_id AND e.is_active = 1
       JOIN books b ON b.id = e.book_id
       WHERE pages_fts MATCH ? AND ${filter.sql}
       ORDER BY bm25(pages_fts)
       LIMIT ?`,
  );
  return searchInStages(keywords, (query) => stmt.all(query, ...filter.params, options.limit ?? 10) as SearchHit[]);
}
