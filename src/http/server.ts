/**
 * Menjalankan server MCP HTTP dan panel admin. Konfigurasi lewat env:
 *   PORT (bawaan 3420), HOST (bawaan 127.0.0.1),
 *   TABANNI_DB (database konten), TABANNI_ACCESS_DB (token, log, sesi admin),
 *   TABANNI_FILES_DIR (folder berisi books/<slug>/images; bawaan data),
 *   ADMIN_USERNAME, ADMIN_PASSWORD_HASH (buat dengan `npm run admin:password`).
 * Jalankan: npm start
 */
import { resolve } from "node:path";
import { accessDatabasePath, openAccessDatabase } from "../access/access.ts";
import { databasePath, openDatabase } from "../db/connection.ts";
import { createApp } from "./app.ts";

const PROJECT_ROOT = resolve(import.meta.dirname, "..", "..");
const port = Number(process.env.PORT ?? 3420);
const host = process.env.HOST ?? "127.0.0.1";

// Database konten dibuka untuk ditulis: koreksi dari panel admin disimpan di sini (PRD §9).
const contentDb = openDatabase();
const accessDb = openAccessDatabase();

const passwordHash = process.env.ADMIN_PASSWORD_HASH ?? "";
if (!passwordHash) console.warn("ADMIN_PASSWORD_HASH belum diisi: login panel admin dimatikan.");

const { app, close } = createApp({
  contentDb,
  accessDb,
  admin: {
    username: process.env.ADMIN_USERNAME ?? "admin",
    passwordHash,
    filesDir: resolve(PROJECT_ROOT, process.env.TABANNI_FILES_DIR ?? "data"),
    staticDir: resolve(PROJECT_ROOT, "dist", "admin"),
    publicUrl: process.env.PUBLIC_URL,
  },
});

const server = app.listen(port, host, () => {
  console.log(`tabanni (MCP + admin) di http://${host}:${port} — konten: ${databasePath()}, akses: ${accessDatabasePath()}`);
});

const shutdown = () => {
  server.close();
  void close().finally(() => {
    contentDb.close();
    accessDb.close();
    process.exit(0);
  });
};
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
