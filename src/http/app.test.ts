import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createToken, listTokens, openAccessDatabase, revokeToken } from "../access/access.ts";
import { openDatabase, type DB } from "../db/connection.ts";
import { importBook } from "../importer/import-book.ts";
import { createApp } from "./app.ts";

let parent: string;
let contentDb: DB;
let accessDb: DB;
let server: Server;
let closeApp: () => Promise<void>;
let base: string;

beforeAll(async () => {
  parent = mkdtempSync(join(tmpdir(), "tabanni-http-"));
  const folder = join(parent, "test");
  mkdirSync(join(folder, "pages"), { recursive: true });
  writeFileSync(
    join(folder, "book.json"),
    JSON.stringify({ slug: "test", type: "kitab", tabanni_status: "tabanni", title: "كتاب", edition: { name: "pdf" } }),
  );
  writeFileSync(
    join(folder, "pages", "0001.md"),
    "---\npdf_page: 1\nprinted_page: 1\nreview_status: unreviewed\n---\n\nالحريات العامة في الديمقراطية\n",
  );
  contentDb = openDatabase(":memory:");
  importBook(contentDb, folder);
  accessDb = openAccessDatabase(":memory:");

  const created = createApp({ contentDb, accessDb });
  closeApp = created.close;
  server = await new Promise<Server>((resolve) => {
    const s = created.app.listen(0, "127.0.0.1", () => resolve(s));
  });
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  await closeApp();
  await new Promise((r) => server.close(r));
  contentDb.close();
  accessDb.close();
  rmSync(parent, { recursive: true, force: true });
});

async function connect(url: string, headers?: Record<string, string>) {
  const client = new Client({ name: "test", version: "1.0.0" });
  await client.connect(new StreamableHTTPClientTransport(new URL(url), { requestInit: { headers } }));
  return client;
}

const firstText = (r: { content: unknown }) => (r.content as Array<{ text: string }>)[0]?.text ?? "";

describe("server MCP HTTP", () => {
  it("/health tanpa token", async () => {
    const res = await fetch(`${base}/health`);
    expect(await res.json()).toMatchObject({ status: "ok", books: 1 });
  });

  it("menolak tanpa token, token palsu, dan token yang dicabut", async () => {
    expect((await fetch(`${base}/mcp`, { method: "POST" })).status).toBe(401);
    expect((await fetch(`${base}/mcp/tbn_palsupalsupalsupalsupalsu`, { method: "POST" })).status).toBe(401);
    const { id, token } = createToken(accessDb, "dicabut");
    revokeToken(accessDb, id);
    expect((await fetch(`${base}/mcp/${token}`, { method: "POST" })).status).toBe(401);
  });

  it("melayani lewat URL berisi token dan lewat header Bearer, serta mencatat log", async () => {
    const { id, token } = createToken(accessDb, "penguji");

    const viaUrl = await connect(`${base}/mcp/${token}`);
    const { tools } = await viaUrl.listTools();
    expect(tools.map((t) => t.name)).toContain("search");
    const hit = await viaUrl.callTool({ name: "search", arguments: { query: "الحريات العامة" } });
    expect(JSON.parse(firstText(hit)).results).toHaveLength(1);
    await viaUrl.close();

    const viaHeader = await connect(`${base}/mcp`, { Authorization: `Bearer ${token}` });
    const books = await viaHeader.callTool({ name: "list_books", arguments: {} });
    expect(JSON.parse(firstText(books))[0]).toMatchObject({ book: "test" });
    await viaHeader.close();

    const summary = listTokens(accessDb).find((t) => t.id === id);
    expect(summary).toMatchObject({ calls_today: 2, calls_total: 2 });
    const logs = accessDb.prepare("SELECT tool, status FROM access_logs WHERE token_id = ? ORDER BY id").all(id);
    expect(logs).toEqual([
      { tool: "search", status: "ok" },
      { tool: "list_books", status: "ok" },
    ]);
  });

  it("menolak panggilan alat setelah kuota harian habis", async () => {
    const { token } = createToken(accessDb, "kuota kecil", 1);
    const client = await connect(`${base}/mcp/${token}`);
    const first = await client.callTool({ name: "list_categories", arguments: {} });
    expect(first.isError).not.toBe(true);
    const second = await client.callTool({ name: "list_categories", arguments: {} });
    expect(second.isError).toBe(true);
    expect(firstText(second)).toMatch(/Kuota harian/);
    await client.close();
  });
});
