/**
 * Panel admin di /admin (PRD §9): API JSON di /admin/api, gambar halaman, dan aplikasi Vue hasil build.
 */
import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import express, { type NextFunction, type Request, type Response, type Router } from "express";
import { z } from "zod";
import type { DB } from "../db/connection.ts";
import { checkSession, createSession, deleteSession, LoginLimiter, safeEqual, SESSION_TTL_DAYS, verifyPassword } from "./auth.ts";
import { AdminNotFound, findPdfByPrinted, getPageForAdmin, listBooksForAdmin, savePage } from "./pages-service.ts";

export interface AdminOptions {
  contentDb: DB;
  accessDb: DB;
  username: string;
  passwordHash: string;
  /** Folder berisi books/<slug>/images/NNNN.png */
  filesDir: string;
  /** Folder hasil build aplikasi Vue (dist/admin); tidak wajib saat tes. */
  staticDir?: string;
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

  api.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof AdminNotFound) {
      res.status(404).json({ error: err.message });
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
