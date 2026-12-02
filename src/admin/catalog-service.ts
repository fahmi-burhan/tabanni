/**
 * Kelola kitab, kategori, dan edisi dari panel admin (PRD §9, tahap 6b).
 * Slug tidak bisa diubah karena dipakai nama folder dan gambar halaman.
 * Kitab dan edisi baru tetap masuk lewat `sync:data` (impor), bukan dari panel.
 */
import type { DB } from "../db/connection.ts";
import type { BookType, TabanniStatus } from "../importer/book-metadata.ts";
import { AdminNotFound } from "./pages-service.ts";

/** Nama kategori/edisi yang bentrok dengan yang sudah ada. */
export class AdminConflict extends Error {}

const isUnique = (err: unknown) => (err as { code?: string }).code === "SQLITE_CONSTRAINT_UNIQUE";

export interface Category {
  id: number;
  name: string;
  description: string;
  book_count: number;
  answer_count: number;
}

export function listCategoriesForAdmin(db: DB): Category[] {
  return db
    .prepare(
      `SELECT c.id, c.name, c.description,
              (SELECT COUNT(*) FROM book_categories bc WHERE bc.category_id = c.id) AS book_count,
              (SELECT COUNT(*) FROM answer_categories ac WHERE ac.category_id = c.id) AS answer_count
       FROM categories c ORDER BY c.name`,
    )
    .all() as Category[];
}

export function saveCategory(db: DB, id: number | null, data: { name: string; description: string }): number {
  try {
    if (id === null) {
      return Number(db.prepare("INSERT INTO categories (name, description) VALUES (?, ?)").run(data.name, data.description).lastInsertRowid);
    }
    const changes = db.prepare("UPDATE categories SET name = ?, description = ? WHERE id = ?").run(data.name, data.description, id).changes;
    if (changes === 0) throw new AdminNotFound("Kategori tidak ditemukan.");
    return id;
  } catch (err) {
    if (isUnique(err)) throw new AdminConflict(`Kategori "${data.name}" sudah ada.`);
    throw err;
  }
}

export function deleteCategory(db: DB, id: number): void {
  if (db.prepare("DELETE FROM categories WHERE id = ?").run(id).changes === 0) throw new AdminNotFound("Kategori tidak ditemukan.");
}

export interface EditionDetail {
  id: number;
  name: string;
  publisher: string | null;
  year: string | null;
  pdf_file: string | null;
  is_active: number;
  page_count: number;
  reviewed_count: number;
}

export interface BookDetail {
  id: number;
  slug: string;
  type: BookType;
  tabanni_status: TabanniStatus;
  title: string;
  alt_title: string | null;
  author: string | null;
  description: string;
  updated_at: string;
  category_ids: number[];
  editions: EditionDetail[];
}

export function getBookDetail(db: DB, slug: string): BookDetail {
  const book = db
    .prepare("SELECT id, slug, type, tabanni_status, title, alt_title, author, description, updated_at FROM books WHERE slug = ?")
    .get(slug) as Omit<BookDetail, "category_ids" | "editions"> | undefined;
  if (!book) throw new AdminNotFound(`Kitab "${slug}" tidak ditemukan.`);
  const category_ids = (
    db.prepare("SELECT category_id FROM book_categories WHERE book_id = ? ORDER BY category_id").all(book.id) as { category_id: number }[]
  ).map((r) => r.category_id);
  const editions = db
    .prepare(
      `SELECT e.id, e.name, e.publisher, e.year, e.pdf_file, e.is_active,
              (SELECT COUNT(*) FROM pages p WHERE p.edition_id = e.id) AS page_count,
              (SELECT COUNT(*) FROM pages p WHERE p.edition_id = e.id AND p.review_status = 'reviewed') AS reviewed_count
       FROM editions e WHERE e.book_id = ? ORDER BY e.is_active DESC, e.id DESC`,
    )
    .all(book.id) as EditionDetail[];
  return { ...book, category_ids, editions };
}

export interface BookUpdate {
  type: BookType;
  tabanni_status: TabanniStatus;
  title: string;
  alt_title: string | null;
  author: string | null;
  description: string;
  category_ids: number[];
}

export function updateBook(db: DB, slug: string, data: BookUpdate): BookDetail {
  const { id } = getBookDetail(db, slug);
  db.transaction(() => {
    db.prepare(
      `UPDATE books SET type = ?, tabanni_status = ?, title = ?, alt_title = ?, author = ?, description = ?,
              updated_at = datetime('now') WHERE id = ?`,
    ).run(data.type, data.tabanni_status, data.title, data.alt_title, data.author, data.description, id);
    db.prepare("DELETE FROM book_categories WHERE book_id = ?").run(id);
    const add = db.prepare("INSERT INTO book_categories (book_id, category_id) SELECT ?, id FROM categories WHERE id = ?");
    for (const c of new Set(data.category_ids)) add.run(id, c);
  })();
  return getBookDetail(db, slug);
}

function editionBook(db: DB, id: number): string {
  const row = db.prepare("SELECT b.slug FROM editions e JOIN books b ON b.id = e.book_id WHERE e.id = ?").get(id) as
    | { slug: string }
    | undefined;
  if (!row) throw new AdminNotFound("Edisi tidak ditemukan.");
  return row.slug;
}

export function updateEdition(db: DB, id: number, data: { name: string; publisher: string | null; year: string | null }): BookDetail {
  const slug = editionBook(db, id);
  try {
    db.prepare("UPDATE editions SET name = ?, publisher = ?, year = ? WHERE id = ?").run(data.name, data.publisher, data.year, id);
  } catch (err) {
    if (isUnique(err)) throw new AdminConflict(`Edisi "${data.name}" sudah ada untuk kitab ini.`);
    throw err;
  }
  return getBookDetail(db, slug);
}

/** Menjadikan satu edisi aktif (yang dicari MCP dan dikoreksi); edisi lain kitab itu dinonaktifkan. */
export function activateEdition(db: DB, id: number): BookDetail {
  const slug = editionBook(db, id);
  db.transaction(() => {
    db.prepare("UPDATE editions SET is_active = 0 WHERE book_id = (SELECT book_id FROM editions WHERE id = ?)").run(id);
    db.prepare("UPDATE editions SET is_active = 1 WHERE id = ?").run(id);
  })();
  return getBookDetail(db, slug);
}
