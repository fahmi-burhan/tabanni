/**
 * Server MCP jarak jauh (PRD §8), Streamable HTTP lewat SDK MCP v2.
 * - /mcp/<token>                      : untuk klien web (Claude, ChatGPT, Gemini) dengan "tanpa autentikasi"
 * - /mcp + Authorization: Bearer <token> : untuk aplikasi pihak ketiga dan klien CLI
 * - /health                           : cek kesehatan tanpa token
 */
import { toNodeHandler } from "@modelcontextprotocol/node";
import { createMcpHandler } from "@modelcontextprotocol/server";
import express, { type NextFunction, type Request, type Response } from "express";
import { callsToday, logCall, verifyToken, type AccessToken } from "../access/access.ts";
import { createAdminRouter, type AdminOptions } from "../admin/router.ts";
import type { DB } from "../db/connection.ts";
import { createServer, VERSION, type ToolGuard } from "../mcp/server.ts";

export interface AppOptions {
  contentDb: DB;
  accessDb: DB;
  /** Panel admin di /admin; tidak dipasang bila tidak diberikan. */
  admin?: Omit<AdminOptions, "contentDb" | "accessDb">;
}

type AuthedRequest = Request & { auth?: { token: string; clientId: string; scopes: string[]; extra: { tokenId: number } } };

function guardFor(accessDb: DB, owner: AccessToken): ToolGuard {
  return {
    before(tool, args) {
      if (callsToday(accessDb, owner.id) >= owner.daily_quota) {
        logCall(accessDb, owner.id, tool, args, "quota_exceeded");
        return `Kuota harian akses ini (${owner.daily_quota} panggilan) sudah habis. Coba lagi besok atau hubungi admin.`;
      }
      return null;
    },
    after(tool, args, isError, resultCount) {
      logCall(accessDb, owner.id, tool, args, isError ? "error" : "ok", resultCount);
    },
  };
}

export function createApp({ contentDb, accessDb, admin }: AppOptions) {
  const handler = createMcpHandler((ctx) => {
    const tokenId = (ctx.authInfo?.extra as { tokenId?: number } | undefined)?.tokenId;
    const owner = tokenId === undefined ? null : (accessDb.prepare(
      "SELECT id, name, daily_quota, is_active, created_at, revoked_at FROM access_tokens WHERE id = ?",
    ).get(tokenId) as AccessToken | undefined) ?? null;
    if (!owner) throw new Error("Permintaan MCP tanpa token yang sah.");
    return createServer(contentDb, { guard: guardFor(accessDb, owner) });
  });
  const mcp = toNodeHandler(handler);

  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", "loopback");

  // Halaman akar: penanda layanan (juga dipakai cek kesehatan skrip deploy di VPS).
  app.get("/", (_req, res) => {
    res.json({ name: "tabanni", description: "Server MCP kitab dan soal-jawab", mcp: "/mcp/<token>", health: "/health" });
  });

  app.get("/health", (_req, res) => {
    const books = (contentDb.prepare("SELECT COUNT(*) AS n FROM books").get() as { n: number }).n;
    res.json({ status: "ok", version: VERSION, books });
  });

  /** Mengambil token dari URL atau header, memverifikasinya, lalu meneruskan identitasnya ke MCP. */
  const authenticate = (req: AuthedRequest, res: Response, next: NextFunction) => {
    const fromPath = typeof req.params.token === "string" ? req.params.token : undefined;
    const header = req.get("authorization");
    const fromHeader = header?.startsWith("Bearer ") ? header.slice(7).trim() : undefined;
    const token = fromPath ?? fromHeader;
    const owner = token ? verifyToken(accessDb, token) : null;
    if (!token || !owner) {
      res.status(401).json({ error: "Token tidak sah atau sudah dicabut." });
      return;
    }
    req.auth = { token: `id:${owner.id}`, clientId: owner.name, scopes: [], extra: { tokenId: owner.id } };
    next();
  };

  const serve = (req: AuthedRequest, res: Response) => {
    void mcp(req, res).catch((err: unknown) => {
      console.error("MCP error:", (err as Error).message);
      if (!res.headersSent) res.status(500).json({ error: "Kesalahan server." });
    });
  };

  app.all("/mcp/:token", authenticate, serve);
  app.all("/mcp", authenticate, serve);

  if (admin) app.use("/admin", createAdminRouter({ ...admin, contentDb, accessDb }));

  app.use((_req, res) => {
    res.status(404).json({ error: "Tidak ditemukan." });
  });

  return { app, close: () => handler.close() };
}
