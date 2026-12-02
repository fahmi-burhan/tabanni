/**
 * Server MCP tabanni lewat stdio, untuk klien lokal seperti Claude Desktop.
 * Jalankan: node src/mcp/stdio.ts
 * Catatan: stdout adalah jalur protokol; log hanya boleh ke stderr.
 */
import { serveStdio } from "@modelcontextprotocol/server/stdio";
import { bukaDatabaseBaca, pathDatabase } from "../db/koneksi.ts";
import { buatServer } from "./server.ts";

const db = bukaDatabaseBaca();
console.error(`tabanni MCP (stdio) memakai ${pathDatabase()}`);

const handle = serveStdio(() => buatServer(db));

const tutup = () => {
  void handle.close();
  db.close();
};
process.on("SIGINT", tutup);
process.on("SIGTERM", tutup);
