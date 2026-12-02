import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { DB } from "../db/connection.ts";
import { normalize } from "../text/normalize.ts";
import { BookMetadata } from "./book-metadata.ts";
import { plainText, readPageFile, type PageFile } from "./read-page.ts";

export interface ImportResult {
  slug: string;
  editionId: number;
  pageCount: number;
  chapterCount: number;
  unreviewedCount: number;
}

export interface ImportOptions {
  /** Izinkan menimpa halaman edisi yang sudah ada di database. */
  overwrite?: boolean;
}

/** Membaca book.json dan semua pages/NNNN.md dari folder satu kitab. */
export function readBookFolder(folder: string): { meta: BookMetadata; pages: PageFile[] } {
  const metaFile = join(folder, "book.json");
  if (!existsSync(metaFile)) throw new Error(`Tidak ada ${metaFile}`);
  const parsed = BookMetadata.safeParse(JSON.parse(readFileSync(metaFile, "utf8")));
  if (!parsed.success) throw new Error(`book.json tidak valid: ${parsed.error.message}`);

  const pagesFolder = join(folder, "pages");
  const fileNames = readdirSync(pagesFolder).filter((f) => /^\d{4}\.md$/.test(f)).sort();
  if (fileNames.length === 0) throw new Error(`Tidak ada file halaman di ${pagesFolder}`);

  const pages = fileNames.map((f) => {
    const page = readPageFile(readFileSync(join(pagesFolder, f), "utf8"), f);
    if (page.pdfPage !== Number(f.slice(0, 4))) {
      throw new Error(`${f}: pdf_page (${page.pdfPage}) tidak sama dengan nama file`);
    }
    return page;
  });
  return { meta: parsed.data, pages };
}

/** Memasukkan satu kitab ke database dalam satu transaksi. */
export function importBook(db: DB, folder: string, options: ImportOptions = {}): ImportResult {
  const { meta, pages } = readBookFolder(folder);

  const run = db.transaction((): ImportResult => {
    db.prepare(
      `INSERT INTO books (slug, type, adoption_status, title, alt_title, author, description)
       VALUES (@slug, @type, @adoption_status, @title, @alt_title, @author, @description)
       ON CONFLICT(slug) DO UPDATE SET
         type = excluded.type, adoption_status = excluded.adoption_status, title = excluded.title,
         alt_title = excluded.alt_title, author = excluded.author,
         description = excluded.description, updated_at = datetime('now')`,
    ).run({
      slug: meta.slug,
      type: meta.type,
      adoption_status: meta.adoption_status,
      title: meta.title,
      alt_title: meta.alt_title ?? null,
      author: meta.author ?? null,
      description: meta.description,
    });
    const bookId = (db.prepare("SELECT id FROM books WHERE slug = ?").get(meta.slug) as { id: number }).id;

    // Kategori: buat bila belum ada, lalu ganti hubungan kitab-kategori.
    db.prepare("DELETE FROM book_categories WHERE book_id = ?").run(bookId);
    for (const c of meta.categories) {
      db.prepare(
        `INSERT INTO categories (name, description) VALUES (?, ?)
         ON CONFLICT(name) DO UPDATE SET description = CASE WHEN excluded.description <> '' THEN excluded.description ELSE description END`,
      ).run(c.name, c.description ?? "");
      const categoryId = (db.prepare("SELECT id FROM categories WHERE name = ?").get(c.name) as { id: number }).id;
      db.prepare("INSERT INTO book_categories (book_id, category_id) VALUES (?, ?)").run(bookId, categoryId);
    }

    // Edisi.
    const e = meta.edition;
    db.prepare(
      `INSERT INTO editions (book_id, name, publisher, year, pdf_file) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(book_id, name) DO UPDATE SET publisher = excluded.publisher, year = excluded.year, pdf_file = excluded.pdf_file`,
    ).run(bookId, e.name, e.publisher ?? null, e.year ?? null, e.pdf_file ?? null);
    const editionId = (
      db.prepare("SELECT id FROM editions WHERE book_id = ? AND name = ?").get(bookId, e.name) as { id: number }
    ).id;
    if (e.is_active) {
      db.prepare("UPDATE editions SET is_active = 0 WHERE book_id = ? AND id <> ?").run(bookId, editionId);
      db.prepare("UPDATE editions SET is_active = 1 WHERE id = ?").run(editionId);
    }

    // Halaman: setelah panel admin berjalan, database menjadi sumber kebenaran (PRD §11),
    // jadi menimpa halaman yang sudah ada harus diminta secara sadar.
    const existing = (db.prepare("SELECT COUNT(*) AS n FROM pages WHERE edition_id = ?").get(editionId) as { n: number }).n;
    if (existing > 0 && !options.overwrite) {
      throw new Error(
        `Edisi "${e.name}" sudah punya ${existing} halaman di database. Pakai --overwrite untuk menggantinya (koreksi di database akan hilang).`,
      );
    }
    db.prepare("DELETE FROM pages WHERE edition_id = ?").run(editionId);

    const insertPage = db.prepare(
      `INSERT INTO pages (edition_id, pdf_page, printed_page, text, search_text, review_status, method)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    );
    const insertChapter = db.prepare(
      "INSERT INTO chapters (edition_id, page_id, title, level, position) VALUES (?, ?, ?, ?, ?)",
    );
    let position = 0;
    for (const p of pages) {
      const info = insertPage.run(
        editionId,
        p.pdfPage,
        p.printedPage,
        p.text,
        normalize(plainText(p.text)),
        p.reviewStatus,
        p.method,
      );
      for (const h of p.headings) {
        insertChapter.run(editionId, Number(info.lastInsertRowid), h.title, h.level, ++position);
      }
    }

    return {
      slug: meta.slug,
      editionId,
      pageCount: pages.length,
      chapterCount: position,
      unreviewedCount: pages.filter((p) => p.reviewStatus === "unreviewed").length,
    };
  });

  return run();
}
