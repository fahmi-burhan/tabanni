/**
 * Panel admin di /admin (PRD §9): API JSON di /admin/api, gambar halaman, dan aplikasi Vue hasil build.
 */
import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import express, { type NextFunction, type Request, type Response, type Router } from "express";
import { z } from "zod";
import type { DB } from "../db/connection.ts";
import { checkSession, createSession, deleteSession, LoginLimiter, safeEqual, SESSION_TTL_DAYS, verifyPassword } from "./auth.ts";
import { createToken, DEFAULT_DAILY_QUOTA, listLogs, listTokens, revokeToken, rotateToken, setQuota } from "../access/access.ts";
import { changeAnswerCategories, decideSuggestions, getAnswer, setAnswerStatus } from "../answers/query.ts";
import { SOURCE_SECTIONS } from "../answers/section.ts";
import { BOOK_TYPES, TABANNI_STATUSES } from "../importer/book-metadata.ts";
import { NotFoundError } from "../library/library.ts";
import { listAnswersForAdmin } from "./answers-service.ts";
import {
  activateEdition,
  AdminConflict,
  deleteCategory,
  getBookDetail,
  listCategoriesForAdmin,
  saveCategory,
  updateBook,
  updateEdition,
} from "./catalog-service.ts";
import { AdminNotFound, findPdfByPrinted, getPageForAdmin, listBooksForAdmin, listPagesForAdmin, savePage } from "./pages-service.ts";

export interface AdminOptions {
  contentDb: DB;
  accessDb: DB;
  username: string;
  passwordHash: string;
  /** Folder berisi books/<slug>/images/NNNN.png */
  filesDir: string;
  /** Folder hasil build aplikasi Vue (dist/admin); tidak wajib saat tes. */
  staticDir?: string;
  /** Alamat publik untuk URL MCP token (PUBLIC_URL); bila kosong, diambil dari permintaan. */
  publicUrl?: string;
}

const COOKIE = "tabanni_admin";
const SLUG = /^[a-z0-9-]+$/;

function readCookie(req: Request, name: string): string | undefined {
  for (const part of (req.headers.cookie ?? "").split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k === name) return decodeURIComponent(v.join("="));
  }
  return undefined;
}

export function createAdminRouter(opts: AdminOptions): Router {
  const router = express.Router();
  const limiter = new LoginLimiter();
  const api = express.Router();
  api.use(express.json({ limit: "1mb" }));

  // Permintaan yang mengubah data harus datang dari halaman admin sendiri (perlindungan CSRF).
  api.use((req, res, next) => {
    if (req.method === "GET" || req.method === "HEAD") return next();
    const origin = req.get("origin");
    if (origin && new URL(origin).host !== req.get("host")) {
      res.status(403).json({ error: "Asal permintaan tidak diizinkan." });
      return;
    }
    next();
  });

  const setCookie = (req: Request, res: Response, value: string, maxAgeSec: number) => {
    const secure = req.secure ? "; Secure" : "";
    res.setHeader(
      "Set-Cookie",
      `${COOKIE}=${encodeURIComponent(value)}; Path=/admin; HttpOnly; SameSite=Strict; Max-Age=${maxAgeSec}${secure}`,
    );
  };

  api.post("/login", (req, res) => {
    const ip = req.ip ?? "?";
    const wait = limiter.retryAfter(ip);
    if (wait > 0) {
      res.setHeader("Retry-After", String(wait));
      res.status(429).json({ error: `Terlalu banyak percobaan. Coba lagi dalam ${Math.ceil(wait / 60)} menit.` });
      return;
    }
    const body = z.object({ username: z.string(), password: z.string() }).safeParse(req.body);
    const ok =
      body.success &&
      opts.passwordHash !== "" &&
      safeEqual(body.data.username, opts.username) &&
      verifyPassword(body.data.password, opts.passwordHash);
    if (!ok) {
      limiter.fail(ip);
      res.status(401).json({ error: "Username atau password salah." });
      return;
    }
    limiter.succeed(ip);
    setCookie(req, res, createSession(opts.accessDb), SESSION_TTL_DAYS * 86400);
    res.json({ ok: true, username: opts.username });
  });

  api.post("/logout", (req, res) => {
    deleteSession(opts.accessDb, readCookie(req, COOKIE));
    setCookie(req, res, "", 0);
    res.json({ ok: true });
  });

  const requireAdmin = (req: Request, res: Response, next: NextFunction) => {
    if (!checkSession(opts.accessDb, readCookie(req, COOKIE))) {
      res.status(401).json({ error: "Silakan masuk terlebih dahulu." });
      return;
    }
    next();
  };

  api.get("/me", requireAdmin, (_req, res) => {
    res.json({ username: opts.username });
  });

  api.get("/books", requireAdmin, (_req, res) => {
    res.json(listBooksForAdmin(opts.contentDb));
  });

  api.get("/books/:slug/find", requireAdmin, (req, res) => {
    const printed = String(req.query.printed ?? "");
    const pdf = findPdfByPrinted(opts.contentDb, String(req.params.slug), printed);
    if (pdf === null) {
      res.status(404).json({ error: `Halaman cetak "${printed}" tidak ditemukan.` });
      return;
    }
    res.json({ pdf_page: pdf });
  });

  api.get("/books/:slug/pages", requireAdmin, (req, res) => {
    res.json(listPagesForAdmin(opts.contentDb, String(req.params.slug)));
  });

  api.get("/books/:slug/pages/:pdf", requireAdmin, (req, res) => {
    res.json(getPageForAdmin(opts.contentDb, String(req.params.slug), Number(req.params.pdf)));
  });

  const SaveBody = z.object({
    text: z.string().max(200_000),
    review_status: z.enum(["reviewed", "unreviewed"]).optional(),
  });
  api.put("/books/:slug/pages/:pdf", requireAdmin, (req, res) => {
    const body = SaveBody.safeParse(req.body);
    if (!body.success) {
      res.status(400).json({ error: "Isi permintaan tidak valid." });
      return;
    }
    res.json(savePage(opts.contentDb, String(req.params.slug), Number(req.params.pdf), body.data));
  });

  // Kitab, kategori, edisi (tahap 6b).
  const text = (max: number) => z.string().trim().max(max);
  const optionalText = (max: number) =>
    z
      .string()
      .trim()
      .max(max)
      .nullable()
      .transform((v) => (v ? v : null));
  const invalid = (res: Response, message = "Isi permintaan tidak valid.") => res.status(400).json({ error: message });

  api.get("/books/:slug", requireAdmin, (req, res) => {
    res.json(getBookDetail(opts.contentDb, String(req.params.slug)));
  });

  const BookBody = z.object({
    type: z.enum(BOOK_TYPES),
    tabanni_status: z.enum(TABANNI_STATUSES),
    title: text(500).min(1),
    alt_title: optionalText(500),
    author: optionalText(200),
    description: text(5000),
    category_ids: z.array(z.number().int().positive()).max(100),
  });
  api.put("/books/:slug", requireAdmin, (req, res) => {
    const body = BookBody.safeParse(req.body);
    if (!body.success) return void invalid(res, "Judul Arab wajib diisi; periksa kembali isian lainnya.");
    res.json(updateBook(opts.contentDb, String(req.params.slug), body.data));
  });

  const CategoryBody = z.object({
    name: text(100).min(1),
    description: text(1000).default(""),
    parent_id: z.number().int().positive().nullable().default(null),
    answer_status: z.enum(["tabanni", "not_tabanni"]).nullable().default(null),
  });
  api.get("/categories", requireAdmin, (_req, res) => {
    res.json(listCategoriesForAdmin(opts.contentDb));
  });
  api.post("/categories", requireAdmin, (req, res) => {
    const body = CategoryBody.safeParse(req.body);
    if (!body.success) return void invalid(res, "Nama kategori wajib diisi (maks. 100 karakter).");
    res.status(201).json({ id: saveCategory(opts.contentDb, null, body.data) });
  });
  api.put("/categories/:id", requireAdmin, (req, res) => {
    const body = CategoryBody.safeParse(req.body);
    if (!body.success) return void invalid(res, "Nama kategori wajib diisi (maks. 100 karakter).");
    res.json({ id: saveCategory(opts.contentDb, Number(req.params.id), body.data) });
  });
  api.delete("/categories/:id", requireAdmin, (req, res) => {
    deleteCategory(opts.contentDb, Number(req.params.id));
    res.json({ ok: true });
  });

  const EditionBody = z.object({ name: text(200).min(1), publisher: optionalText(200), year: optionalText(20) });
  api.put("/editions/:id", requireAdmin, (req, res) => {
    const body = EditionBody.safeParse(req.body);
    if (!body.success) return void invalid(res, "Nama edisi wajib diisi.");
    res.json(updateEdition(opts.contentDb, Number(req.params.id), body.data));
  });
  api.post("/editions/:id/activate", requireAdmin, (req, res) => {
    res.json(activateEdition(opts.contentDb, Number(req.params.id)));
  });

  // Soal-jawab (tahap 6b).
  const AnswerQuery = z.object({
    status: z.enum(TABANNI_STATUSES).optional(),
    year: z.union([z.literal("none"), z.coerce.number().int().min(1900).max(2200)]).optional(),
    q: z.string().max(200).optional(),
    category: z.union([z.literal("none"), z.coerce.number().int().positive()]).optional(),
    section: z.enum(SOURCE_SECTIONS).optional(),
    suggested: z.coerce.number().int().positive().optional(),
    page: z.coerce.number().int().min(1).optional(),
    per_page: z.coerce.number().int().min(1).max(200).optional(),
  });
  api.get("/answers", requireAdmin, (req, res) => {
    const query = AnswerQuery.safeParse(Object.fromEntries(Object.entries(req.query).filter(([, v]) => v !== "")));
    if (!query.success) {
      res.status(400).json({ error: "Filter tidak valid." });
      return;
    }
    const { per_page, q, ...rest } = query.data;
    res.json(listAnswersForAdmin(opts.contentDb, { ...rest, q: q?.trim() || undefined, perPage: per_page }));
  });

  api.get("/answers/:id", requireAdmin, (req, res) => {
    res.json(getAnswer(opts.contentDb, Number(req.params.id)));
  });

  const StatusBody = z.object({
    ids: z.array(z.number().int().positive()).min(1).max(1000),
    status: z.enum(TABANNI_STATUSES),
  });
  const CategoriesBody = z
    .object({
      ids: z.array(z.number().int().positive()).min(1).max(1000),
      add: z.array(z.number().int().positive()).max(100).default([]),
      remove: z.array(z.number().int().positive()).max(100).default([]),
    })
    .refine((b) => b.add.length + b.remove.length > 0);
  api.put("/answers/categories", requireAdmin, (req, res) => {
    const body = CategoriesBody.safeParse(req.body);
    if (!body.success) return void invalid(res);
    res.json({ changed: changeAnswerCategories(opts.contentDb, body.data.ids, body.data) });
  });

  const SuggestionsBody = z.object({
    category_id: z.number().int().positive(),
    action: z.enum(["approve", "reject"]),
    /** Kosong = semua usulan kategori itu. */
    ids: z.array(z.number().int().positive()).min(1).max(1000).optional(),
  });
  api.put("/answers/suggestions", requireAdmin, (req, res) => {
    const body = SuggestionsBody.safeParse(req.body);
    if (!body.success) return void invalid(res);
    const { category_id, action, ids } = body.data;
    res.json({ changed: decideSuggestions(opts.contentDb, category_id, action === "approve", ids) });
  });

  api.put("/answers/status", requireAdmin, (req, res) => {
    const body = StatusBody.safeParse(req.body);
    if (!body.success) {
      res.status(400).json({ error: "Isi permintaan tidak valid." });
      return;
    }
    res.json({ changed: setAnswerStatus(opts.contentDb, body.data.status, body.data.ids) });
  });

  // Akses & token (tahap 6b). Nilai token hanya dikirim sekali, saat dibuat atau diganti.
  const baseUrl = (req: Request) => (opts.publicUrl || `${req.protocol}://${req.get("host")}`).replace(/\/$/, "");
  const issued = (req: Request, t: { id: number; token: string }) => ({
    id: t.id,
    token: t.token,
    web_url: `${baseUrl(req)}/mcp/${t.token}`,
    app_url: `${baseUrl(req)}/mcp`,
  });
  const Quota = z.number().int().min(0).max(100_000);

  api.get("/tokens", requireAdmin, (req, res) => {
    res.json({ tokens: listTokens(opts.accessDb), base_url: baseUrl(req), default_quota: DEFAULT_DAILY_QUOTA });
  });

  api.post("/tokens", requireAdmin, (req, res) => {
    const body = z.object({ name: z.string().trim().min(1).max(100), daily_quota: Quota.optional() }).safeParse(req.body);
    if (!body.success) {
      res.status(400).json({ error: "Nama wajib diisi (maks. 100 karakter) dan kuota harus angka 0–100000." });
      return;
    }
    res.status(201).json(issued(req, createToken(opts.accessDb, body.data.name, body.data.daily_quota ?? DEFAULT_DAILY_QUOTA)));
  });

  api.post("/tokens/:id/revoke", requireAdmin, (req, res) => {
    if (!revokeToken(opts.accessDb, Number(req.params.id))) {
      res.status(404).json({ error: "Token tidak ditemukan atau sudah dicabut." });
      return;
    }
    res.json({ ok: true });
  });

  api.post("/tokens/:id/rotate", requireAdmin, (req, res) => {
    const t = rotateToken(opts.accessDb, Number(req.params.id));
    if (!t) {
      res.status(404).json({ error: "Token tidak ditemukan atau sudah dicabut." });
      return;
    }
    res.json(issued(req, t));
  });

  api.put("/tokens/:id/quota", requireAdmin, (req, res) => {
    const body = z.object({ daily_quota: Quota }).safeParse(req.body);
    if (!body.success) {
      res.status(400).json({ error: "Kuota harus angka bulat 0–100000." });
      return;
    }
    if (!setQuota(opts.accessDb, Number(req.params.id), body.data.daily_quota)) {
      res.status(404).json({ error: "Token tidak ditemukan." });
      return;
    }
    res.json({ ok: true });
  });

  const LogQuery = z.object({
    token: z.coerce.number().int().positive().optional(),
    status: z.enum(["ok", "error", "quota_exceeded", "empty"]).optional(),
    page: z.coerce.number().int().min(1).optional(),
  });
  api.get("/logs", requireAdmin, (req, res) => {
    const q = LogQuery.safeParse(Object.fromEntries(Object.entries(req.query).filter(([, v]) => v !== "")));
    if (!q.success) {
      res.status(400).json({ error: "Filter tidak valid." });
      return;
    }
    res.json(listLogs(opts.accessDb, { tokenId: q.data.token, status: q.data.status, page: q.data.page }));
  });

  api.use((_req, res) => {
    res.status(404).json({ error: "Alamat API tidak dikenal." });
  });

  api.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof AdminNotFound || err instanceof NotFoundError) {
      res.status(404).json({ error: err.message });
      return;
    }
    if (err instanceof AdminConflict) {
      res.status(409).json({ error: err.message });
      return;
    }
    console.error("Admin API error:", (err as Error).message);
    res.status(500).json({ error: "Kesalahan server." });
  });

  router.use("/api", api);

  // Gambar halaman (hanya untuk admin).
  router.get("/images/:slug/:file", requireAdmin, (req, res) => {
    const slug = String(req.params.slug);
    const file = String(req.params.file);
    if (!SLUG.test(slug) || !/^\d{4}\.png$/.test(file)) {
      res.status(400).end();
      return;
    }
    const path = resolve(opts.filesDir, "books", slug, "images", file);
    if (!existsSync(path)) {
      res.status(404).end();
      return;
    }
    res.setHeader("Cache-Control", "private, max-age=86400");
    res.sendFile(path);
  });

  // Aplikasi Vue (single-page): file statis, lainnya kembali ke index.html.
  if (opts.staticDir && existsSync(opts.staticDir)) {
    const staticDir = opts.staticDir;
    router.use(express.static(staticDir, { index: false, maxAge: "1h" }));
    router.get(/.*/, (_req, res) => {
      res.setHeader("Cache-Control", "no-cache");
      res.sendFile(join(staticDir, "index.html"));
    });
  }

  return router;
}
