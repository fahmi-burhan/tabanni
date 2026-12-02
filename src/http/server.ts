/**
 * Menjalankan server MCP HTTP. Konfigurasi lewat env:
 *   PORT (bawaan 3420), HOST (bawaan 127.0.0.1),
 *   TABANNI_DB (database konten, dibuka hanya-baca), TABANNI_ACCESS_DB (token dan log).
 * Jalankan: npm start
 */
import { accessDatabasePath, openAccessDatabase } from "../access/access.ts";
import { databasePath, openDatabaseReadonly } from "../db/connection.ts";
import { createApp } from "./app.ts";

const port = Number(process.env.PORT ?? 3420);
const host = process.env.HOST ?? "127.0.0.1";

const contentDb = openDatabaseReadonly();
const accessDb = openAccessDatabase();
const { app, close } = createApp({ contentDb, accessDb });

const server = app.listen(port, host, () => {
  console.log(`tabanni MCP (HTTP) di http://${host}:${port} — konten: ${databasePath()}, akses: ${accessDatabasePath()}`);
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
