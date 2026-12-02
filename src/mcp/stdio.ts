/**
 * Server MCP tabanni lewat stdio, untuk klien lokal seperti Claude Desktop.
 * Jalankan: node src/mcp/stdio.ts
 * Catatan: stdout adalah jalur protokol; log hanya boleh ke stderr.
 */
import { serveStdio } from "@modelcontextprotocol/server/stdio";
import { databasePath, openDatabaseReadonly } from "../db/connection.ts";
import { createServer } from "./server.ts";

const db = openDatabaseReadonly();
console.error(`tabanni MCP (stdio) memakai ${databasePath()}`);

const handle = serveStdio(() => createServer(db));

const shutdown = () => {
  void handle.close();
  db.close();
};
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
