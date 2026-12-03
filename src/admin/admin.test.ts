import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { logCall, openAccessDatabase, verifyToken } from "../access/access.ts";
import { openDatabase, type DB } from "../db/connection.ts";
import { importBook } from "../importer/import-book.ts";
import { createApp } from "../http/app.ts";
import { search } from "../search/search.ts";
import { hashPassword, LoginLimiter, verifyPassword } from "./auth.ts";

const PASSWORD = "kata-sandi-uji-yang-panjang";
let parent: string;
let contentDb: DB;
let accessDb: DB;
let server: Server;
let closeApp: () => Promise<void>;
let base: string;

const md = (pdf: number, printed: number | null, body: string) =>
  `---\npdf_page: ${pdf}\nprinted_page: ${printed ?? "null"}\nreview_status: unreviewed\n---\n\n${body}\n`;

beforeAll(async () => {
  parent = mkdtempSync(join(tmpdir(), "tabanni-admin-"));
  const folder = join(parent, "books", "uji");
  mkdirSync(join(folder, "pages"), { recursive: true });
  mkdirSync(join(folder, "images"), { recursive: true });
  writeFileSync(
    join(folder, "book.json"),
    JSON.stringify({ slug: "uji", type: "kitab", tabanni_status: "tabanni", title: "كتاب", edition: { name: "pdf" } }),
  );
  writeFileSync(join(folder, "pages", "0001.md"), md(1, null, "# عنوان"));
  writeFileSync(join(folder, "pages", "0002.md"), md(2, 1, "نص الصفحه الاولي"));
  writeFileSync(join(folder, "pages", "0003.md"), md(3, 2, "نص الصفحه الثانيه"));
  writeFileSync(join(folder, "images", "0002.png"), Buffer.from([0x89, 0x50, 0x4e, 0x47]));

  contentDb = openDatabase(":memory:");
  importBook(contentDb, folder);
  const addAnswer = contentDb.prepare(
    `INSERT INTO answers (source_url, title, text, search_text, gregorian_date, tabanni_status, fetched_at)
     VALUES (?, ?, ?, ?, ?, ?, datetime('now'))`,
  );
  addAnswer.run("https://contoh/1", "جواب سؤال: الربا", "نص عن الربا", "نص عن الربا", "2020-05-01", "undetermined");
  addAnswer.run("https://contoh/2", "جواب سؤال: الخلافه", "نص عن الخلافه", "نص عن الخلافه", "2021-01-02", "tabanni");
  addAnswer.run("https://contoh/3", "جواب سؤال: البيع", "نص عن البيع والربا", "نص عن البيع والربا", null, "undetermined");
  accessDb = openAccessDatabase(":memory:");
  const created = createApp({
    contentDb,
    accessDb,
    admin: { username: "admin", passwordHash: hashPassword(PASSWORD), filesDir: parent },
  });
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

async function login(password = PASSWORD) {
  const res = await fetch(`${base}/admin/api/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username: "admin", password }),
  });
  const cookie = res.headers.get("set-cookie")?.split(";")[0] ?? "";
  return { status: res.status, cookie };
}

describe("auth", () => {
  it("hash dan verifikasi password", () => {
    const h = hashPassword("rahasia-sekali");
    expect(h.startsWith("scrypt$")).toBe(true);
    expect(verifyPassword("rahasia-sekali", h)).toBe(true);
    expect(verifyPassword("salah", h)).toBe(false);
  });

  it("pembatas login mengunci setelah 5 kali gagal", () => {
    const l = new LoginLimiter(5, 60_000);
    for (let i = 0; i < 5; i++) l.fail("1.1.1.1", 1000);
    expect(l.retryAfter("1.1.1.1", 2000)).toBeGreaterThan(0);
    expect(l.retryAfter("1.1.1.1", 62_000)).toBe(0);
  });
});

describe("API admin", () => {
  it("menolak tanpa sesi dan dengan password salah", async () => {
    expect((await fetch(`${base}/admin/api/books`)).status).toBe(401);
    expect((await fetch(`${base}/admin/api/tidak-ada`)).status).toBe(404);
    expect((await login("salah")).status).toBe(401);
  });

  it("login, daftar kitab, buka halaman, dan gambar", async () => {
    const { status, cookie } = await login();
    expect(status).toBe(200);
    const books = await (await fetch(`${base}/admin/api/books`, { headers: { cookie } })).json();
    expect(books[0]).toMatchObject({ slug: "uji", page_count: 3, reviewed_count: 0, first_unreviewed_pdf: 1 });

    const page = await (await fetch(`${base}/admin/api/books/uji/pages/2`, { headers: { cookie } })).json();
    expect(page).toMatchObject({ pdf_page: 2, printed_page: "1", previous_pdf: 1, next_pdf: 3, next_unreviewed_pdf: 3 });

    const found = await (await fetch(`${base}/admin/api/books/uji/find?printed=٢`, { headers: { cookie } })).json();
    expect(found).toEqual({ pdf_page: 3 });

    const img = await fetch(`${base}/admin/images/uji/0002.png`, { headers: { cookie } });
    expect(img.status).toBe(200);
    expect((await fetch(`${base}/admin/images/uji/0002.png`)).status).toBe(401);
    expect((await fetch(`${base}/admin/images/..%2F..%2Fx/0002.png`, { headers: { cookie } })).status).toBe(400);
  });

  it("menyimpan koreksi: riwayat, indeks pencarian, daftar isi, dan status", async () => {
    const { cookie } = await login();
    const put = (pdf: number, body: unknown, extra: Record<string, string> = {}) =>
      fetch(`${base}/admin/api/books/uji/pages/${pdf}`, {
        method: "PUT",
        headers: { cookie, "Content-Type": "application/json", ...extra },
        body: JSON.stringify(body),
      });

    const saved = await (await put(2, { text: "## باب جديد\n\nنص مصحح عن الشورى" })).json();
    expect(saved).toMatchObject({ review_status: "unreviewed", text: "## باب جديد\n\nنص مصحح عن الشورى" });
    expect(search(contentDb, "الشورى").map((h) => h.pdf_page)).toEqual([2]);
    const chapters = contentDb.prepare("SELECT title FROM chapters ORDER BY position").all();
    expect(chapters).toEqual([{ title: "عنوان" }, { title: "باب جديد" }]);
    expect(contentDb.prepare("SELECT COUNT(*) AS n FROM page_revisions").get()).toEqual({ n: 1 });

    const reviewed = await (await put(2, { text: saved.text, review_status: "reviewed" })).json();
    expect(reviewed.review_status).toBe("reviewed");
    expect(reviewed.reviewed_at).not.toBeNull();
    expect(reviewed.reviewed_count).toBe(1);

    const list = await (await fetch(`${base}/admin/api/books/uji/pages`, { headers: { cookie } })).json();
    expect(list).toMatchObject({ page_count: 3, reviewed_count: 1 });
    expect(list.pages[0]).toMatchObject({ pdf_page: 1, printed_page: null, chapter: "عنوان", preview: "عنوان" });
    expect(list.pages[1]).toMatchObject({ pdf_page: 2, review_status: "reviewed", chapter: "باب جديد", preview: "باب جديد نص مصحح عن الشورى" });
    expect((await fetch(`${base}/admin/api/books/tidak-ada/pages`, { headers: { cookie } })).status).toBe(404);

    expect((await put(2, { text: "x" }, { origin: "https://jahat.example" })).status).toBe(403);
    expect((await put(99, { text: "x" })).status).toBe(404);
  });

  it("soal-jawab: daftar, filter, baca, dan ubah status massal", async () => {
    const { cookie } = await login();
    const get = async (qs: string) => (await fetch(`${base}/admin/api/answers${qs}`, { headers: { cookie } })).json();

    const all = await get("");
    expect(all.total).toBe(3);
    expect(all.counts).toEqual({ tabanni: 1, not_tabanni: 0, undetermined: 2 });
    expect(all.items.map((a: { id: number }) => a.id)).toEqual([2, 1, 3]);
    expect(all.years).toEqual([
      { year: "2021", count: 1 },
      { year: "2020", count: 1 },
      { year: null, count: 1 },
    ]);

    expect((await get("?status=undetermined")).total).toBe(2);
    expect((await get("?year=none")).items.map((a: { id: number }) => a.id)).toEqual([3]);
    const found = await get(`?q=${encodeURIComponent("الربا")}&status=undetermined`);
    expect(found.items.map((a: { id: number }) => a.id).sort()).toEqual([1, 3]);
    expect(found.items[0].snippet).toContain("[");
    expect((await fetch(`${base}/admin/api/answers?status=x`, { headers: { cookie } })).status).toBe(400);

    const one = await (await fetch(`${base}/admin/api/answers/1`, { headers: { cookie } })).json();
    expect(one).toMatchObject({ id: 1, text: "نص عن الربا", source_url: "https://contoh/1" });
    expect((await fetch(`${base}/admin/api/answers/99`, { headers: { cookie } })).status).toBe(404);

    const put = await fetch(`${base}/admin/api/answers/status`, {
      method: "PUT",
      headers: { cookie, "Content-Type": "application/json" },
      body: JSON.stringify({ ids: [1, 3], status: "not_tabanni" }),
    });
    expect(await put.json()).toEqual({ changed: 2 });
    expect((await get("")).counts).toEqual({ tabanni: 1, not_tabanni: 2, undetermined: 0 });

    // Kategori soal-jawab
    const catId = Number(contentDb.prepare("INSERT INTO categories (name) VALUES ('usury')").run().lastInsertRowid);
    const putCats = (body: unknown) =>
      fetch(`${base}/admin/api/answers/categories`, {
        method: "PUT",
        headers: { cookie, "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
    expect((await putCats({ ids: [1, 3] })).status).toBe(400);
    expect(await (await putCats({ ids: [1, 3, 99], add: [catId] })).json()).toEqual({ changed: 2 });
    expect(await (await putCats({ ids: [1, 3], add: [catId] })).json()).toEqual({ changed: 0 });
    const byCat = await get(`?category=${catId}`);
    expect(byCat.items.map((a: { id: number; categories: string[] }) => [a.id, a.categories])).toEqual([
      [1, ["usury"]],
      [3, ["usury"]],
    ]);
    expect((await get("?category=none")).items.map((a: { id: number }) => a.id)).toEqual([2]);
    expect(await (await putCats({ ids: [3], remove: [catId] })).json()).toEqual({ changed: 1 });
    expect((await get("?category=none")).total).toBe(2);
    contentDb.prepare("UPDATE answers SET source_section = 'jurisprudence' WHERE id = 1").run();
    const bySection = await get("?section=jurisprudence");
    expect(bySection.items.map((a: { id: number; source_section: string }) => [a.id, a.source_section])).toEqual([
      [1, "jurisprudence"],
    ]);
    expect(bySection.sections).toContainEqual({ section: "jurisprudence", count: 1 });
    expect((await get("?section=x")).error).toBeDefined();
    const cats = await (await fetch(`${base}/admin/api/categories`, { headers: { cookie } })).json();
    expect(cats.find((c: { name: string }) => c.name === "usury")).toMatchObject({ answer_count: 1 });
    expect((await fetch(`${base}/admin/api/answers`)).status).toBe(401);
  });

  it("token: buat, daftar, kuota, ganti, cabut, dan log", async () => {
    const { cookie } = await login();
    const call = (method: string, path: string, body?: unknown) =>
      fetch(`${base}/admin/api${path}`, {
        method,
        headers: { cookie, "Content-Type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body),
      });

    expect((await call("POST", "/tokens", { name: "  " })).status).toBe(400);
    const created = await call("POST", "/tokens", { name: "Penguji", daily_quota: 50 });
    expect(created.status).toBe(201);
    const t1 = await created.json();
    expect(t1.token).toMatch(/^tbn_/);
    expect(t1.web_url).toBe(`${base}/mcp/${t1.token}`);
    expect(verifyToken(accessDb, t1.token)?.name).toBe("Penguji");

    logCall(accessDb, t1.id, "search", { query: "الشورى" }, "ok", 0);
    logCall(accessDb, t1.id, "get_page", {}, "quota_exceeded");
    const list = await (await call("GET", "/tokens")).json();
    const row = list.tokens.find((t: { id: number }) => t.id === t1.id);
    expect(row).toMatchObject({ name: "Penguji", daily_quota: 50, calls_today: 1, calls_total: 2 });
    expect(JSON.stringify(list)).not.toContain(t1.token);

    expect((await call("PUT", `/tokens/${t1.id}/quota`, { daily_quota: 10 })).status).toBe(200);
    expect((await call("PUT", `/tokens/${t1.id}/quota`, { daily_quota: -1 })).status).toBe(400);

    const t2 = await (await call("POST", `/tokens/${t1.id}/rotate`)).json();
    expect(verifyToken(accessDb, t1.token)).toBeNull();
    expect(verifyToken(accessDb, t2.token)).toMatchObject({ name: "Penguji", daily_quota: 10 });

    expect((await call("POST", `/tokens/${t2.id}/revoke`)).status).toBe(200);
    expect(verifyToken(accessDb, t2.token)).toBeNull();
    expect((await call("POST", `/tokens/${t2.id}/revoke`)).status).toBe(404);

    const logs = await (await call("GET", `/logs?token=${t1.id}`)).json();
    expect(logs.total).toBe(2);
    expect(logs.items[0]).toMatchObject({ tool: "get_page", status: "quota_exceeded", token_name: "Penguji" });
    expect((await (await call("GET", "/logs?status=ok")).json()).total).toBe(1);
    expect((await fetch(`${base}/admin/api/tokens`)).status).toBe(401);
  });

  it("kitab, kategori, dan edisi", async () => {
    const { cookie } = await login();
    const call = async (method: string, path: string, body?: unknown) => {
      const res = await fetch(`${base}/admin/api${path}`, {
        method,
        headers: { cookie, "Content-Type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      return { status: res.status, data: await res.json() };
    };

    const c1 = await call("POST", "/categories", { name: "economy", description: "اقتصاد" });
    expect(c1.status).toBe(201);
    expect((await call("POST", "/categories", { name: "economy" })).status).toBe(409);
    // Kategori bertingkat: satu tingkat saja.
    const child = await call("POST", "/categories", { name: "money", parent_id: c1.data.id });
    expect(child.status).toBe(201);
    expect((await call("POST", "/categories", { name: "gold", parent_id: child.data.id })).status).toBe(409);
    expect((await call("PUT", `/categories/${c1.data.id}`, { name: "economy", parent_id: c1.data.id })).status).toBe(409);
    expect((await call("DELETE", `/categories/${child.data.id}`)).status).toBe(200);
    const c2 = await call("POST", "/categories", { name: "education" });

    const detail = await call("GET", "/books/uji");
    expect(detail.data).toMatchObject({ slug: "uji", type: "kitab", title: "كتاب", category_ids: [] });
    expect(detail.data.editions).toHaveLength(1);
    expect(detail.data.editions[0]).toMatchObject({ name: "pdf", is_active: 1, page_count: 3 });

    const update = {
      type: "nashrah",
      tabanni_status: "not_tabanni",
      title: "كتاب جديد",
      alt_title: "  ",
      author: "مؤلف",
      description: "وصف",
      category_ids: [c1.data.id, c2.data.id, 9999],
    };
    const saved = await call("PUT", "/books/uji", update);
    expect(saved.data).toMatchObject({ type: "nashrah", tabanni_status: "not_tabanni", alt_title: null, author: "مؤلف" });
    expect(saved.data.category_ids).toEqual([c1.data.id, c2.data.id]);
    expect((await call("PUT", "/books/uji", { ...update, title: "" })).status).toBe(400);
    expect((await call("PUT", "/books/tidak-ada", update)).status).toBe(404);

    const books = await call("GET", "/books");
    expect(books.data[0]).toMatchObject({ title: "كتاب جديد", categories: ["economy", "education"] });
    expect((await call("GET", "/categories")).data.find((c: { name: string }) => c.name === "economy").book_count).toBe(1);

    expect((await call("PUT", `/categories/${c1.data.id}`, { name: "economics", description: "" })).status).toBe(200);
    expect((await call("DELETE", `/categories/${c2.data.id}`)).status).toBe(200);
    expect((await call("GET", "/books/uji")).data.category_ids).toEqual([c1.data.id]);

    const ed = detail.data.editions[0].id;
    const edSaved = await call("PUT", `/editions/${ed}`, { name: "طبعة ٢٠٢٢", publisher: "دار الأمة", year: "2022" });
    expect(edSaved.data.editions[0]).toMatchObject({ name: "طبعة ٢٠٢٢", publisher: "دار الأمة", year: "2022" });
    contentDb.prepare("INSERT INTO editions (book_id, name) VALUES (?, 'lama')").run(detail.data.id);
    const lama = (contentDb.prepare("SELECT id FROM editions WHERE name = 'lama'").get() as { id: number }).id;
    const act = await call("POST", `/editions/${lama}/activate`);
    expect(act.data.editions.map((e: { name: string; is_active: number }) => [e.name, e.is_active])).toEqual([
      ["lama", 1],
      ["طبعة ٢٠٢٢", 0],
    ]);
    await call("POST", `/editions/${ed}/activate`);
    expect((await call("GET", "/books")).data[0].page_count).toBe(3);
  });

  it("logout menghapus sesi", async () => {
    const { cookie } = await login();
    await fetch(`${base}/admin/api/logout`, { method: "POST", headers: { cookie } });
    expect((await fetch(`${base}/admin/api/me`, { headers: { cookie } })).status).toBe(401);
  });
});
