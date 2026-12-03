/**
 * Kelola kitab, kategori, dan edisi dari panel admin (PRD §9, tahap 6b).
 * Slug tidak bisa diubah karena dipakai nama folder dan gambar halaman.
 * Kitab dan edisi baru tetap masuk lewat `sync:data` (impor), bukan dari panel.
 */
import type { DB } from "../db/connection.ts";
import type { BookType, TabanniStatus } from "../importer/book-metadata.ts";
import { CATEGORY_COUNTS } from "../library/library.ts";
import { AdminNotFound } from "./pages-service.ts";

/** Isian yang bentrok dengan data yang sudah ada (nama kembar, induk kategori yang tidak sah). */
export class AdminConflict extends Error {}

const isUnique = (err: unknown) => (err as { code?: string }).code === "SQLITE_CONSTRAINT_UNIQUE";

export interface Category {
  id: number;
  name: string;
  description: string;
  parent_id: number | null;
  /** Status yang otomatis diberikan ke soal-jawab "undetermined" saat kategori dipasang. */
  answer_status: TabanniStatus | null;
  book_count: number;
  answer_count: number;
  /** Usulan yang menunggu keputusan admin (tidak termasuk kategori anak). */
  suggestion_count: number;
}

export function listCategoriesForAdmin(db: DB): Category[] {
  return db
    .prepare(
      `SELECT c.id, c.name, c.description, c.parent_id, c.answer_status, ${CATEGORY_COUNTS},
              (SELECT COUNT(*) FROM answer_category_suggestions s WHERE s.category_id = c.id AND s.is_rejected = 0) AS suggestion_count
       FROM categories c LEFT JOIN categories parent ON parent.id = c.parent_id
       ORDER BY COALESCE(parent.name, c.name), parent.name IS NOT NULL, c.name`,
    )
    .all() as Category[];
}

export interface CategoryData {
  name: string;
  description: string;
  parent_id: number | null;
  answer_status: TabanniStatus | null;
}

/** Hanya satu tingkat: induk tidak boleh punya induk, dan kategori yang punya anak tidak boleh menjadi anak. */
function checkParent(db: DB, id: number | null, parentId: number | null): void {
  if (parentId === null) return;
  const parent = db.prepare("SELECT parent_id FROM categories WHERE id = ?").get(parentId) as { parent_id: number | null } | undefined;
  if (!parent || parentId === id) throw new AdminConflict("Kategori induk tidak valid.");
  if (parent.parent_id !== null) throw new AdminConflict("Kategori induk tidak boleh berada di bawah kategori lain.");
  if (id !== null && db.prepare("SELECT 1 FROM categories WHERE parent_id = ?").get(id)) {
    throw new AdminConflict("Kategori ini punya kategori anak, jadi tidak bisa dimasukkan ke kategori lain.");
  }
}

export function saveCategory(db: DB, id: number | null, data: CategoryData): number {
  checkParent(db, id, data.parent_id);
  const values = [data.name, data.description, data.parent_id, data.answer_status];
  try {
    if (id === null) {
      return Number(
        db.prepare("INSERT INTO categories (name, description, parent_id, answer_status) VALUES (?, ?, ?, ?)").run(...values).lastInsertRowid,
      );
    }
    const changes = db
      .prepare("UPDATE categories SET name = ?, description = ?, parent_id = ?, answer_status = ? WHERE id = ?")
      .run(...values, id).changes;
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
