import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client, InMemoryTransport } from "@modelcontextprotocol/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { openDatabase, type DB } from "../db/connection.ts";
import { importBook } from "../importer/import-book.ts";
import { createServer, INSTRUCTIONS } from "./server.ts";

const md = (pdf: number, printed: number | null, body: string) =>
  `---\npdf_page: ${pdf}\nprinted_page: ${printed ?? "null"}\nreview_status: unreviewed\n---\n\n${body}\n`;

let parent: string;
let db: DB;
let client: Client;

beforeAll(async () => {
  parent = mkdtempSync(join(tmpdir(), "tabanni-mcp-"));
  const folder = join(parent, "test");
  mkdirSync(join(folder, "pages"), { recursive: true });
  writeFileSync(
    join(folder, "book.json"),
    JSON.stringify({
      slug: "test",
      type: "kitab",
      tabanni_status: "tabanni",
      title: "كتاب الاختبار",
      categories: [{ name: "system of government", description: "nizham al-hukm" }],
      edition: { name: "edisi pdf" },
    }),
  );
  writeFileSync(join(folder, "pages", "0001.md"), md(1, null, "# الديمقراطية نظام كفر"));
  writeFileSync(
    join(folder, "pages", "0002.md"),
    md(2, 2, "قال تعالى:﴿فَلاَ وَرَبِّكَ لاَ يُؤْمِنُونَ حَتَّى يُحَكِّمُوكَ﴾ وهي الحريات العامة."),
  );
  writeFileSync(join(folder, "pages", "0003.md"), md(3, 3, "## فصل\n\nوالحريات العامة أربع."));

  db = openDatabase(":memory:");
  importBook(db, folder);

  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await createServer(db).connect(serverTransport);
  client = new Client({ name: "test", version: "1.0.0" });
  await client.connect(clientTransport);
});

afterAll(async () => {
  await client.close();
  db.close();
  rmSync(parent, { recursive: true, force: true });
});

async function call(name: string, args: Record<string, unknown> = {}) {
  const result = await client.callTool({ name, arguments: args });
  const text = (result.content as Array<{ type: string; text: string }>)[0]?.text ?? "";
  return { isError: result.isError === true, text, data: result.isError ? null : JSON.parse(text) };
}

describe("server MCP tabanni", () => {
  it("mengirim instruksi dan delapan alat hanya-baca", async () => {
    expect(client.getInstructions()).toBe(INSTRUCTIONS);
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual([
      "find_verse",
      "get_answer",
      "get_page",
      "get_table_of_contents",
      "list_books",
      "list_categories",
      "search",
      "search_answers",
    ]);
    expect(tools.every((t) => t.annotations?.readOnlyHint === true)).toBe(true);
  });

  it("list_categories dan list_books", async () => {
    expect((await call("list_categories")).data).toEqual([
      { name: "system of government", parent: null, description: "nizham al-hukm", book_count: 1, answer_count: 0 },
    ]);
    const books = (await call("list_books", { category: "system of government" })).data;
    expect(books).toHaveLength(1);
    expect(books[0]).toMatchObject({ book: "test", page_count: 3, unreviewed_count: 3, categories: ["system of government"] });
    expect((await call("list_books", { tabanni_status: ["not_tabanni"] })).data).toEqual([]);
  });

  it("get_table_of_contents", async () => {
    const toc = (await call("get_table_of_contents", { book: "test" })).data;
    expect(toc.chapters).toEqual([
      { title: "الديمقراطية نظام كفر", level: 1, printed_page: null, pdf_page: 1 },
      { title: "فصل", level: 2, printed_page: "3", pdf_page: 3 },
    ]);
  });

  it("search mengembalikan rujukan, dan catatan bila kosong", async () => {
    const { results } = (await call("search", { query: "الحريات العامة" })).data;
    expect(results.map((r: { printed_page: string }) => r.printed_page).sort()).toEqual(["2", "3"]);
    const empty = (await call("search", { query: "اقتصاد" })).data;
    expect(empty.results).toEqual([]);
    expect(empty.note).toMatch(/bahasa Arab/);
  });

  it("search melonggarkan kata kunci bertahap", async () => {
    // "بالحريات" tidak ada persis; tanpa imbuhan "بال" cocok.
    expect((await call("search", { query: "بالحريات" })).data.results).toHaveLength(2);
    // Hanya salah satu kata yang ada.
    const { results } = (await call("search", { query: "والحريات الاقتصادية" })).data;
    expect(results.length).toBeGreaterThan(0);
    expect(results.every((r: { partial_match?: boolean }) => r.partial_match === true)).toBe(true);
    const full = (await call("search", { query: "الحريات العامة" })).data.results;
    expect(full[0].partial_match).toBeUndefined();
  });

  it("search memberi tahu bila yang cocok hanya sumber berstatus lain", async () => {
    db.prepare("UPDATE books SET tabanni_status = 'undetermined'").run();
    const { results, note } = (await call("search", { query: "الحريات العامة" })).data;
    db.prepare("UPDATE books SET tabanni_status = 'tabanni'").run();
    expect(results).toEqual([]);
    expect(note).toMatch(/ada 2 sumber lain.*undetermined/);
  });

  it("get_page memakai nomor cetak, angka Arab, atau pdf:<n>", async () => {
    const p = (await call("get_page", { book: "test", page: "٢" })).data;
    expect(p).toMatchObject({ printed_page: "2", previous_page: "pdf:1", next_page: "3" });
    expect(p.text).toContain("﴿فَلاَ وَرَبِّكَ");
    expect((await call("get_page", { book: "test", page: "pdf:1" })).data.pdf_page).toBe(1);
  });

  it("get_page memberi pesan yang jelas bila tidak ditemukan", async () => {
    const r = await call("get_page", { book: "test", page: 99 });
    expect(r.isError).toBe(true);
    expect(r.text).toMatch(/2–3/);
    expect((await call("get_table_of_contents", { book: "missing" })).isError).toBe(true);
  });

  it("search_answers dan get_answer", async () => {
    db.prepare(
      `INSERT INTO answers (source_url, title, question, answer, text, search_text, gregorian_date, tabanni_status, fetched_at)
       VALUES ('https://contoh/1.html', 'جواب سؤال: الشورى', 'ما الشورى؟', 'الشورى أخذ الرأي', 'نص كامل', 'جواب سوال: الشوري نص كامل', '2020-05-01', 'tabanni', datetime('now'))`,
    ).run();
    const { results } = (await call("search_answers", { query: "الشورى", year_from: 2019 })).data;
    expect(results).toHaveLength(1);
    expect(results[0]).toMatchObject({ categories: [], source_section: null });
    const a = (await call("get_answer", { id: results[0].id })).data;
    expect(a).toMatchObject({ source_url: "https://contoh/1.html", question: "ما الشورى؟", categories: [] });

    db.prepare("INSERT INTO categories (name) VALUES ('consultation')").run();
    db.prepare(
      "INSERT INTO answer_categories (answer_id, category_id) SELECT ?, id FROM categories WHERE name = 'consultation'",
    ).run(results[0].id);
    db.prepare("UPDATE answers SET source_section = 'political' WHERE id = ?").run(results[0].id);
    const byCat = (await call("search_answers", { query: "الشورى", category: "consultation", source_section: "political" })).data;
    expect(byCat.results[0]).toMatchObject({ categories: ["consultation"], source_section: "political" });
    // Menyaring kategori induk ikut mencakup anaknya.
    db.prepare("INSERT INTO categories (name) VALUES ('politics')").run();
    db.prepare("UPDATE categories SET parent_id = (SELECT id FROM categories WHERE name = 'politics') WHERE name = 'consultation'").run();
    expect((await call("search_answers", { query: "الشورى", category: "politics" })).data.results).toHaveLength(1);
    expect((await call("search_answers", { query: "الشورى", category: "economy" })).data.results).toEqual([]);
    expect((await call("search_answers", { query: "الشورى", source_section: "jurisprudence" })).data.results).toEqual([]);
    const cats = (await call("list_categories", {})).data;
    expect(cats.find((c: { name: string }) => c.name === "consultation")).toMatchObject({
      parent: "politics",
      answer_count: 1,
      book_count: 0,
    });
    expect(cats.find((c: { name: string }) => c.name === "politics")).toMatchObject({ parent: null, answer_count: 1 });
    expect((await call("get_answer", { id: 999 })).isError).toBe(true);
  });

  it("find_verse menemukan kutipan tanpa memedulikan harakat", async () => {
    const { results } = (await call("find_verse", { verse_text: "فلا وربك لا يؤمنون" })).data;
    expect(results).toHaveLength(1);
    expect(results[0]).toMatchObject({ book: "test", printed_page: "2" });
    expect(results[0].verse).toBe("﴿فَلاَ وَرَبِّكَ لاَ يُؤْمِنُونَ حَتَّى يُحَكِّمُوكَ﴾");
  });
});
