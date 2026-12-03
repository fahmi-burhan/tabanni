/**
 * Kueri baca untuk alat MCP: kategori, kitab, daftar isi, halaman, dan ayat.
 * Semua kueri hanya melihat edisi aktif (PRD §4.1).
 */
import type { DB } from "../db/connection.ts";
import type { TabanniStatus, BookType } from "../importer/book-metadata.ts";
import { bookFilterSql, type BookFilter } from "../search/search.ts";
import { normalize } from "../text/normalize.ts";

export class NotFoundError extends Error {}

export interface Category {
  name: string;
  /** Kategori induk; menyaring induk ikut mencakup anak-anaknya. */
  parent: string | null;
  description: string;
  book_count: number;
  answer_count: number;
}

/** Jumlah kitab dan soal-jawab per kategori (alias c), termasuk yang ada di kategori anaknya. */
export const CATEGORY_COUNTS = `
  (SELECT COUNT(DISTINCT bc.book_id) FROM book_categories bc JOIN categories x ON x.id = bc.category_id
    WHERE c.id IN (x.id, x.parent_id)) AS book_count,
  (SELECT COUNT(DISTINCT ac.answer_id) FROM answer_categories ac JOIN categories x ON x.id = ac.category_id
    WHERE c.id IN (x.id, x.parent_id)) AS answer_count`;

export function listCategories(db: DB): Category[] {
  return db
    .prepare(
      `SELECT c.name, parent.name AS parent, c.description, ${CATEGORY_COUNTS}
       FROM categories c LEFT JOIN categories parent ON parent.id = c.parent_id
       ORDER BY COALESCE(parent.name, c.name), parent.name IS NOT NULL, c.name`,
    )
    .all() as Category[];
}

export interface Book {
  book: string;
  title: string;
  alt_title: string | null;
  author: string | null;
  description: string;
  type: BookType;
  tabanni_status: TabanniStatus;
  categories: string[];
  edition: string;
  page_count: number;
  unreviewed_count: number;
}

export function listBooks(db: DB, filter: BookFilter = {}): Book[] {
  const f = bookFilterSql(filter);
  const rows = db
    .prepare(
      `SELECT b.slug AS book, b.title, b.alt_title, b.author, b.description, b.type, b.tabanni_status,
              e.name AS edition,
              (SELECT group_concat(c.name, '|') FROM book_categories bc JOIN categories c ON c.id = bc.category_id
                WHERE bc.book_id = b.id) AS categories,
              (SELECT COUNT(*) FROM pages p WHERE p.edition_id = e.id) AS page_count,
              (SELECT COUNT(*) FROM pages p WHERE p.edition_id = e.id AND p.review_status = 'unreviewed') AS unreviewed_count
       FROM books b JOIN editions e ON e.book_id = b.id AND e.is_active = 1
       WHERE ${f.sql}
       ORDER BY b.title`,
    )
    .all(...f.params) as Array<Omit<Book, "categories"> & { categories: string | null }>;
  return rows.map((r) => ({ ...r, categories: r.categories ? r.categories.split("|") : [] }));
}

interface ActiveBook {
  id: number;
  slug: string;
  title: string;
  type: BookType;
  tabanni_status: TabanniStatus;
  edition_id: number;
  edition: string;
}

/** Data dasar satu kitab beserta edisi aktifnya; melempar NotFoundError bila tidak ada. */
function activeBook(db: DB, slug: string): ActiveBook {
  const book = db
    .prepare(
      `SELECT b.id, b.slug, b.title, b.type, b.tabanni_status, e.id AS edition_id, e.name AS edition
       FROM books b JOIN editions e ON e.book_id = b.id AND e.is_active = 1 WHERE b.slug = ?`,
    )
    .get(slug) as ActiveBook | undefined;
  if (!book) throw new NotFoundError(`Kitab "${slug}" tidak ditemukan. Lihat list_books untuk slug yang benar.`);
  return book;
}

export interface Chapter {
  title: string;
  level: number;
  printed_page: string | null;
  pdf_page: number;
}

export function tableOfContents(db: DB, slug: string): { book: string; title: string; chapters: Chapter[] } {
  const b = activeBook(db, slug);
  const chapters = db
    .prepare(
      `SELECT ch.title, ch.level, p.printed_page, p.pdf_page
       FROM chapters ch JOIN pages p ON p.id = ch.page_id WHERE ch.edition_id = ? ORDER BY ch.position`,
    )
    .all(b.edition_id) as Chapter[];
  return { book: b.slug, title: b.title, chapters };
}

export interface Page {
  book: string;
  title: string;
  type: BookType;
  tabanni_status: TabanniStatus;
  edition: string;
  printed_page: string | null;
  pdf_page: number;
  review_status: string;
  text: string;
  previous_page: string | null;
  next_page: string | null;
}

interface PageRow {
  pdf_page: number;
  printed_page: string | null;
  review_status: string;
  text: string;
}

/**
 * Membuka satu halaman. `page` adalah nomor cetak (PRD §4.1).
 * Halaman tanpa nomor cetak (mis. sampul) bisa dibuka dengan "pdf:<nomor>".
 */
export function getPage(db: DB, slug: string, page: string): Page {
  const b = activeBook(db, slug);

  const ref = normalize(page.trim());
  const pdf = /^pdf:(\d+)$/i.exec(ref);
  const row = (
    pdf
      ? db.prepare("SELECT * FROM pages WHERE edition_id = ? AND pdf_page = ?").get(b.edition_id, Number(pdf[1]))
      : db.prepare("SELECT * FROM pages WHERE edition_id = ? AND printed_page = ?").get(b.edition_id, ref)
  ) as PageRow | undefined;

  if (!row) {
    const range = db
      .prepare(
        `SELECT MIN(CAST(printed_page AS INTEGER)) AS first, MAX(CAST(printed_page AS INTEGER)) AS last
         FROM pages WHERE edition_id = ? AND printed_page IS NOT NULL`,
      )
      .get(b.edition_id) as { first: number | null; last: number | null };
    throw new NotFoundError(
      `Halaman "${page}" tidak ada di "${slug}". Halaman cetak yang tersedia: ${range.first ?? "-"}–${range.last ?? "-"}. ` +
        `Halaman tanpa nomor cetak bisa dibuka dengan "pdf:<nomor>".`,
    );
  }

  const neighbour = (step: 1 | -1) => {
    const n = db
      .prepare("SELECT printed_page, pdf_page FROM pages WHERE edition_id = ? AND pdf_page = ?")
      .get(b.edition_id, row.pdf_page + step) as { printed_page: string | null; pdf_page: number } | undefined;
    return n ? (n.printed_page ?? `pdf:${n.pdf_page}`) : null;
  };

  return {
    book: b.slug,
    title: b.title,
    type: b.type,
    tabanni_status: b.tabanni_status,
    edition: b.edition,
    printed_page: row.printed_page,
    pdf_page: row.pdf_page,
    review_status: row.review_status,
    text: row.text,
    previous_page: neighbour(-1),
    next_page: neighbour(1),
  };
}

export interface VerseQuote {
  book: string;
  title: string;
  tabanni_status: TabanniStatus;
  printed_page: string | null;
  pdf_page: number;
  review_status: string;
  verse: string;
}

/** Bagian teks di dalam ﴿ … ﴾ (penutup "}" juga diterima karena ada salah cetak). */
const VERSE = /﴿([^﴾}]*)[﴾}]/g;

const lettersOnly = (s: string) => normalize(s).replace(/[^\p{L}\p{N} ]/gu, "").replace(/\s+/g, " ").trim();

/**
 * Mencari tempat sebuah ayat dikutip. Cocok bila potongan (tanpa harakat)
 * ada di dalam teks ayat pada halaman. Ayat yang terpotong di pergantian
 * halaman bisa terlewat.
 */
export function findVerse(db: DB, verseText: string, filter: BookFilter & { limit?: number } = {}): VerseQuote[] {
  const target = lettersOnly(verseText);
  if ([...target].length < 3) return [];
  const f = bookFilterSql(filter);
  const limit = filter.limit ?? 20;

  const candidates = db
    .prepare(
      `SELECT b.slug AS book, b.title, b.tabanni_status, p.printed_page, p.pdf_page, p.review_status, p.text
       FROM pages p
       JOIN editions e ON e.id = p.edition_id AND e.is_active = 1
       JOIN books b ON b.id = e.book_id
       WHERE p.text LIKE '%﴿%' AND ${f.sql}
       ORDER BY b.title, p.pdf_page`,
    )
    .all(...f.params) as Array<Omit<VerseQuote, "verse"> & { text: string }>;

  const results: VerseQuote[] = [];
  for (const { text, ...meta } of candidates) {
    for (const m of text.matchAll(VERSE)) {
      const content = m[1] ?? "";
      if (lettersOnly(content).includes(target)) {
        results.push({ ...meta, verse: `﴿${content.trim()}﴾` });
        if (results.length >= limit) return results;
      }
    }
  }
  return results;
}
