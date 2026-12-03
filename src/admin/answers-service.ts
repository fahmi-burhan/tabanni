/**
 * Soal-jawab di panel admin (PRD §9, tahap 6b): daftar dengan filter, baca utuh, dan ubah status tabanni.
 * Berbeda dengan alat MCP, admin melihat SEMUA status (bawaan: semua).
 */
import type { DB } from "../db/connection.ts";
import { TABANNI_STATUSES, type TabanniStatus } from "../importer/book-metadata.ts";
import { categoriesOf, suggestionsOf } from "../answers/query.ts";
import type { SourceSection } from "../answers/section.ts";
import { buildQuery } from "../search/search.ts";

export interface AnswerListOptions {
  status?: TabanniStatus;
  /** Tahun Masehi, atau "none" untuk soal-jawab tanpa tanggal. */
  year?: number | "none";
  /** Kata kunci Arab (minimal 3 huruf per kata). */
  q?: string;
  /** id kategori, atau "none" untuk soal-jawab yang belum berkategori. */
  category?: number | "none";
  section?: SourceSection;
  /** id kategori: hanya soal-jawab yang punya usulan kategori itu (belum diputuskan). */
  suggested?: number;
  page?: number;
  perPage?: number;
}

export interface AnswerRow {
  id: number;
  title: string;
  hijri_date: string | null;
  gregorian_date: string | null;
  tabanni_status: TabanniStatus;
  source_section: SourceSection | null;
  categories: string[];
  /** Kategori yang diusulkan dan belum diputuskan admin. */
  suggestions: string[];
  source_url: string;
  snippet: string | null;
}

export interface AnswerList {
  items: AnswerRow[];
  total: number;
  page: number;
  per_page: number;
  /** Jumlah per status untuk filter tahun/kata kunci yang sama (tanpa filter status). */
  counts: Record<TabanniStatus, number>;
  years: { year: string | null; count: number }[];
  sections: { section: SourceSection | null; count: number }[];
  /** Pemeriksaan terakhir soal-jawab baru di situs; null bila belum pernah. */
  last_check: { checked_at: string; added: number; failed: number; error: string | null } | null;
}

export function listAnswersForAdmin(db: DB, opts: AnswerListOptions = {}): AnswerList {
  const perPage = Math.min(Math.max(opts.perPage ?? 50, 1), 200);
  const page = Math.max(opts.page ?? 1, 1);

  const where: string[] = [];
  const params: unknown[] = [];
  let from = "answers a";
  let snippet = "NULL";
  let order = "a.gregorian_date IS NULL, a.gregorian_date DESC, a.id DESC";

  const query = opts.q ? buildQuery(opts.q) : "";
  if (opts.q && !query) {
    return { items: [], total: 0, page, per_page: perPage, counts: emptyCounts(), ...summary(db) };
  }
  if (query) {
    from = "answers_fts JOIN answers a ON a.id = answers_fts.rowid";
    where.push("answers_fts MATCH ?");
    params.push(query);
    snippet = "snippet(answers_fts, 0, '[', ']', ' … ', 48)";
    order = "bm25(answers_fts)";
  }
  if (opts.year === "none") where.push("a.gregorian_date IS NULL");
  else if (opts.year) {
    where.push("substr(a.gregorian_date, 1, 4) = ?");
    params.push(String(opts.year));
  }
  if (opts.category === "none") where.push("NOT EXISTS (SELECT 1 FROM answer_categories ac WHERE ac.answer_id = a.id)");
  else if (opts.category) {
    where.push(
      `a.id IN (SELECT ac.answer_id FROM answer_categories ac JOIN categories c ON c.id = ac.category_id
                WHERE ? IN (c.id, c.parent_id))`,
    );
    params.push(opts.category);
  }
  if (opts.suggested) {
    where.push("a.id IN (SELECT answer_id FROM answer_category_suggestions WHERE category_id = ? AND is_rejected = 0)");
    params.push(opts.suggested);
  }
  if (opts.section) {
    where.push("a.source_section = ?");
    params.push(opts.section);
  }

  const baseWhere = where.length ? `WHERE ${where.join(" AND ")}` : "";
  const counts = emptyCounts();
  for (const r of db
    .prepare(`SELECT a.tabanni_status AS s, COUNT(*) AS n FROM ${from} ${baseWhere} GROUP BY a.tabanni_status`)
    .all(...params) as { s: TabanniStatus; n: number }[]) {
    counts[r.s] = r.n;
  }

  if (opts.status) {
    where.push("a.tabanni_status = ?");
    params.push(opts.status);
  }
  const fullWhere = where.length ? `WHERE ${where.join(" AND ")}` : "";
  const total = (db.prepare(`SELECT COUNT(*) AS n FROM ${from} ${fullWhere}`).get(...params) as { n: number }).n;
  const rows = db
    .prepare(
      `SELECT a.id, a.title, a.hijri_date, a.gregorian_date, a.tabanni_status, a.source_section, a.source_url,
              ${snippet} AS snippet
       FROM ${from} ${fullWhere} ORDER BY ${order} LIMIT ? OFFSET ?`,
    )
    .all(...params, perPage, (page - 1) * perPage) as Omit<AnswerRow, "categories" | "suggestions">[];
  const ids = rows.map((r) => r.id);
  const cats = categoriesOf(db, ids);
  const suggested = suggestionsOf(db, ids);
  const items = rows.map((r) => ({ ...r, categories: cats.get(r.id) ?? [], suggestions: suggested.get(r.id) ?? [] }));

  return { items, total, page, per_page: perPage, counts, ...summary(db) };
}

function emptyCounts(): Record<TabanniStatus, number> {
  return Object.fromEntries(TABANNI_STATUSES.map((s) => [s, 0])) as Record<TabanniStatus, number>;
}

const summary = (db: DB) => ({ years: years(db), sections: sections(db), last_check: lastCheck(db) });

function lastCheck(db: DB): AnswerList["last_check"] {
  const row = db.prepare("SELECT checked_at, added, failed, error FROM answer_checks ORDER BY id DESC LIMIT 1").get();
  return (row as AnswerList["last_check"] | undefined) ?? null;
}

function years(db: DB) {
  return db
    .prepare(
      `SELECT substr(gregorian_date, 1, 4) AS year, COUNT(*) AS count FROM answers
       GROUP BY year ORDER BY year IS NULL, year DESC`,
    )
    .all() as { year: string | null; count: number }[];
}

function sections(db: DB) {
  return db
    .prepare("SELECT source_section AS section, COUNT(*) AS count FROM answers GROUP BY source_section ORDER BY count DESC")
    .all() as { section: SourceSection | null; count: number }[];
}
