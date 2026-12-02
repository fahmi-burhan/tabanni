import type { DB } from "../db/connection.ts";
import type { AdoptionStatus, BookType } from "../importer/book-metadata.ts";
import { normalize } from "../text/normalize.ts";

export interface BookFilter {
  /** Bawaan: hanya sumber berstatus adopted/tabanni (PRD §4.0). */
  adoptionStatus?: AdoptionStatus[];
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
  adoption_status: AdoptionStatus;
  pdf_page: number;
  printed_page: string | null;
  review_status: string;
  snippet: string;
}

/**
 * Menyusun kueri FTS5 dari kata kunci Arab.
 * Setiap kata menjadi frasa terpisah (semuanya wajib ada). Tokenizer trigram
 * butuh minimal 3 huruf, jadi kata yang lebih pendek dibuang.
 */
export function buildQuery(keywords: string): string | null {
  const words = normalize(keywords)
    .split(" ")
    .map((w) => w.replace(/[^\p{L}\p{N}]/gu, ""))
    .filter((w) => [...w].length >= 3);
  if (words.length === 0) return null;
  return words.map((w) => `"${w}"`).join(" ");
}

/** Potongan WHERE untuk filter kitab (alias tabel kitab: b). */
export function bookFilterSql(filter: BookFilter): { sql: string; params: unknown[] } {
  const statuses = filter.adoptionStatus && filter.adoptionStatus.length > 0 ? filter.adoptionStatus : ["adopted"];
  let sql = `b.adoption_status IN (${statuses.map(() => "?").join(", ")})`;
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
    sql += ` AND EXISTS (SELECT 1 FROM book_categories bc JOIN categories c ON c.id = bc.category_id
                         WHERE bc.book_id = b.id AND c.name = ?)`;
    params.push(filter.category);
  }
  return { sql, params };
}

export function search(db: DB, keywords: string, options: SearchOptions = {}): SearchHit[] {
  const query = buildQuery(keywords);
  if (!query) return [];
  const filter = bookFilterSql(options);

  return db
    .prepare(
      `SELECT b.slug AS book, b.title, b.type, b.adoption_status,
              p.pdf_page, p.printed_page, p.review_status,
              snippet(pages_fts, 0, '[', ']', ' … ', 64) AS snippet
       FROM pages_fts
       JOIN pages p ON p.id = pages_fts.rowid
       JOIN editions e ON e.id = p.edition_id AND e.is_active = 1
       JOIN books b ON b.id = e.book_id
       WHERE pages_fts MATCH ? AND ${filter.sql}
       ORDER BY bm25(pages_fts)
       LIMIT ?`,
    )
    .all(query, ...filter.params, options.limit ?? 10) as SearchHit[];
}
