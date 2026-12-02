/** Kueri dan perubahan data untuk panel admin (koreksi halaman). Melihat semua status tabanni. */
import type { DB } from "../db/connection.ts";
import { plainText, readPageFile } from "../importer/read-page.ts";
import { normalize } from "../text/normalize.ts";

export class AdminNotFound extends Error {}

export interface AdminBook {
  slug: string;
  title: string;
  alt_title: string | null;
  type: string;
  tabanni_status: string;
  edition: string;
  page_count: number;
  reviewed_count: number;
  first_unreviewed_pdf: number | null;
  author: string | null;
  categories: string[];
}

export function listBooksForAdmin(db: DB): AdminBook[] {
  const rows = db
    .prepare(
      `SELECT b.slug, b.title, b.alt_title, b.type, b.tabanni_status, e.name AS edition, b.author,
              (SELECT json_group_array(c.name) FROM book_categories bc JOIN categories c ON c.id = bc.category_id
               WHERE bc.book_id = b.id) AS categories,
              (SELECT COUNT(*) FROM pages p WHERE p.edition_id = e.id) AS page_count,
              (SELECT COUNT(*) FROM pages p WHERE p.edition_id = e.id AND p.review_status = 'reviewed') AS reviewed_count,
              (SELECT MIN(pdf_page) FROM pages p WHERE p.edition_id = e.id AND p.review_status = 'unreviewed') AS first_unreviewed_pdf
       FROM books b JOIN editions e ON e.book_id = b.id AND e.is_active = 1
       ORDER BY b.title`,
    )
    .all() as (Omit<AdminBook, "categories"> & { categories: string })[];
  return rows.map((r) => ({ ...r, categories: (JSON.parse(r.categories) as string[]).sort() }));
}

interface Edition {
  edition_id: number;
  slug: string;
  title: string;
  alt_title: string | null;
}

function editionOf(db: DB, slug: string): Edition {
  const row = db
    .prepare(
      `SELECT e.id AS edition_id, b.slug, b.title, b.alt_title
       FROM books b JOIN editions e ON e.book_id = b.id AND e.is_active = 1 WHERE b.slug = ?`,
    )
    .get(slug) as Edition | undefined;
  if (!row) throw new AdminNotFound(`Kitab "${slug}" tidak ditemukan.`);
  return row;
}

export interface AdminPage {
  book: { slug: string; title: string; alt_title: string | null };
  pdf_page: number;
  printed_page: string | null;
  page_count: number;
  reviewed_count: number;
  review_status: string;
  reviewed_at: string | null;
  text: string;
  previous_pdf: number | null;
  next_pdf: number | null;
  next_unreviewed_pdf: number | null;
}

export function getPageForAdmin(db: DB, slug: string, pdfPage: number): AdminPage {
  const ed = editionOf(db, slug);
  const page = db
    .prepare("SELECT pdf_page, printed_page, review_status, reviewed_at, text FROM pages WHERE edition_id = ? AND pdf_page = ?")
    .get(ed.edition_id, pdfPage) as
    | { pdf_page: number; printed_page: string | null; review_status: string; reviewed_at: string | null; text: string }
    | undefined;
  if (!page) throw new AdminNotFound(`Halaman PDF ${pdfPage} tidak ada di "${slug}".`);

  const one = (sql: string, ...params: unknown[]) =>
    (db.prepare(sql).get(...params) as { v: number | null } | undefined)?.v ?? null;
  const counts = db
    .prepare(
      `SELECT COUNT(*) AS page_count, SUM(review_status = 'reviewed') AS reviewed_count FROM pages WHERE edition_id = ?`,
    )
    .get(ed.edition_id) as { page_count: number; reviewed_count: number | null };

  return {
    book: { slug: ed.slug, title: ed.title, alt_title: ed.alt_title },
    ...page,
    page_count: counts.page_count,
    reviewed_count: counts.reviewed_count ?? 0,
    previous_pdf: one("SELECT MAX(pdf_page) AS v FROM pages WHERE edition_id = ? AND pdf_page < ?", ed.edition_id, pdfPage),
    next_pdf: one("SELECT MIN(pdf_page) AS v FROM pages WHERE edition_id = ? AND pdf_page > ?", ed.edition_id, pdfPage),
    next_unreviewed_pdf:
      one(
        "SELECT MIN(pdf_page) AS v FROM pages WHERE edition_id = ? AND pdf_page > ? AND review_status = 'unreviewed'",
        ed.edition_id,
        pdfPage,
      ) ??
      one(
        "SELECT MIN(pdf_page) AS v FROM pages WHERE edition_id = ? AND pdf_page <> ? AND review_status = 'unreviewed'",
        ed.edition_id,
        pdfPage,
      ),
  };
}

export interface PageListItem {
  pdf_page: number;
  printed_page: string | null;
  review_status: "reviewed" | "unreviewed";
  reviewed_at: string | null;
  /** Judul bab pertama yang dimulai di halaman ini, bila ada. */
  chapter: string | null;
  /** Awal teks halaman (tanpa penanda judul/tebal) untuk mengenali halaman. */
  preview: string;
}

/** Semua halaman edisi aktif sebuah kitab, untuk daftar halaman di panel (PRD §9). */
export function listPagesForAdmin(db: DB, slug: string) {
  const ed = editionOf(db, slug);
  const rows = db
    .prepare(
      `SELECT p.pdf_page, p.printed_page, p.review_status, p.reviewed_at, p.text,
              (SELECT c.title FROM chapters c WHERE c.page_id = p.id ORDER BY c.position LIMIT 1) AS chapter
       FROM pages p WHERE p.edition_id = ? ORDER BY p.pdf_page`,
    )
    .all(ed.edition_id) as (Omit<PageListItem, "preview"> & { text: string })[];
  const pages: PageListItem[] = rows.map(({ text, ...r }) => ({
    ...r,
    preview: plainText(text).replace(/\s+/g, " ").trim().slice(0, 120),
  }));
  return {
    book: { slug: ed.slug, title: ed.title, alt_title: ed.alt_title },
    page_count: pages.length,
    reviewed_count: pages.filter((p) => p.review_status === "reviewed").length,
    pages,
  };
}

/** Mencari halaman PDF dari nomor halaman cetak (untuk kolom lompat). */
export function findPdfByPrinted(db: DB, slug: string, printed: string): number | null {
  const ed = editionOf(db, slug);
  const row = db
    .prepare("SELECT pdf_page FROM pages WHERE edition_id = ? AND printed_page = ? ORDER BY pdf_page LIMIT 1")
    .get(ed.edition_id, normalize(printed.trim())) as { pdf_page: number } | undefined;
  return row?.pdf_page ?? null;
}

/** Judul `#`/`##` di teks halaman, dengan format yang sama seperti saat impor. */
function headingsOf(text: string) {
  return readPageFile(`---\npdf_page: 1\nprinted_page: null\nreview_status: unreviewed\n---\n${text}`, "panel").headings;
}

/** Menyusun ulang daftar isi satu edisi dari teks halaman-halamannya. */
function rebuildChapters(db: DB, editionId: number): void {
  db.prepare("DELETE FROM chapters WHERE edition_id = ?").run(editionId);
  const pages = db.prepare("SELECT id, text FROM pages WHERE edition_id = ? ORDER BY pdf_page").all(editionId) as Array<{
    id: number;
    text: string;
  }>;
  const insert = db.prepare("INSERT INTO chapters (edition_id, page_id, title, level, position) VALUES (?, ?, ?, ?, ?)");
  let position = 0;
  for (const p of pages) for (const h of headingsOf(p.text)) insert.run(editionId, p.id, h.title, h.level, ++position);
}

export interface SaveInput {
  text: string;
  review_status?: "reviewed" | "unreviewed";
}

/** Menyimpan teks halaman (versi lama masuk riwayat), memperbarui indeks pencarian dan daftar isi. */
export function savePage(db: DB, slug: string, pdfPage: number, input: SaveInput): AdminPage {
  const ed = editionOf(db, slug);
  const text = input.text.replace(/\r\n/g, "\n").trim();
  const run = db.transaction(() => {
    const current = db
      .prepare("SELECT id, text, review_status FROM pages WHERE edition_id = ? AND pdf_page = ?")
      .get(ed.edition_id, pdfPage) as { id: number; text: string; review_status: string } | undefined;
    if (!current) throw new AdminNotFound(`Halaman PDF ${pdfPage} tidak ada di "${slug}".`);

    const status = input.review_status ?? current.review_status;
    if (current.text === text && current.review_status === status) return;

    db.prepare("INSERT INTO page_revisions (page_id, text, review_status) VALUES (?, ?, ?)").run(
      current.id,
      current.text,
      current.review_status,
    );
    db.prepare(
      `UPDATE pages SET text = ?, search_text = ?, review_status = ?,
         reviewed_at = CASE WHEN ? = 'reviewed' AND review_status <> 'reviewed' THEN datetime('now')
                            WHEN ? = 'unreviewed' THEN NULL ELSE reviewed_at END
       WHERE id = ?`,
    ).run(text, normalize(plainText(text)), status, status, status, current.id);
    if (current.text !== text) rebuildChapters(db, ed.edition_id);
  });
  run();
  return getPageForAdmin(db, slug, pdfPage);
}
