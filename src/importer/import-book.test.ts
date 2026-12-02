import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { openDatabase, type DB } from "../db/connection.ts";
import { buildQuery, search } from "../search/search.ts";
import { importBook } from "./import-book.ts";
import { readPageFile } from "./read-page.ts";

function pageMd(pdf: number, printed: number | null, status: string, body: string): string {
  return `---\npdf_page: ${pdf}\nprinted_page: ${printed ?? "null"}\nreview_status: ${status}\nmethod: claude_transcription\n---\n\n${body}\n`;
}

function makeBook(parent: string, slug: string, adoptionStatus: string): string {
  const folder = join(parent, slug);
  mkdirSync(join(folder, "pages"), { recursive: true });
  writeFileSync(
    join(folder, "book.json"),
    JSON.stringify({
      slug,
      type: "book",
      adoption_status: adoptionStatus,
      title: `كتاب ${slug}`,
      categories: [{ name: "sistem pemerintahan" }],
      edition: { name: "edisi pdf", is_active: true },
    }),
  );
  writeFileSync(
    join(folder, "pages", "0001.md"),
    pageMd(1, null, "reviewed", "# الدّيمُقراطيّة نظامُ كُفْر\n\nمن منشورات حزب التحرير"),
  );
  writeFileSync(
    join(folder, "pages", "0002.md"),
    pageMd(2, 2, "unreviewed", "● والديمقراطية نظام حكم وضعه البشر، **ولا علاقة له بوحي**."),
  );
  return folder;
}

describe("readPageFile", () => {
  it("membaca bagian atas, teks, dan judul", () => {
    const p = readPageFile(pageMd(1, null, "reviewed", "# عنوان\n\nنص"), "0001.md");
    expect(p).toMatchObject({ pdfPage: 1, printedPage: null, reviewStatus: "reviewed" });
    expect(p.headings).toEqual([{ level: 1, title: "عنوان" }]);
    expect(p.text).toBe("# عنوان\n\nنص");
  });

  it("menolak review_status yang tidak dikenal", () => {
    expect(() => readPageFile(pageMd(1, 1, "done", "نص"), "0001.md")).toThrow(/tidak valid/);
  });
});

describe("importBook + search", () => {
  let parent: string;
  let db: DB;

  beforeEach(() => {
    parent = mkdtempSync(join(tmpdir(), "tabanni-"));
    db = openDatabase(":memory:");
  });
  afterEach(() => {
    db.close();
    rmSync(parent, { recursive: true, force: true });
  });

  it("memasukkan halaman, bab, dan kategori", () => {
    const result = importBook(db, makeBook(parent, "test", "adopted"));
    expect(result).toMatchObject({ pageCount: 2, chapterCount: 1, unreviewedCount: 1 });
    expect(db.prepare("SELECT name FROM categories").all()).toEqual([{ name: "sistem pemerintahan" }]);
  });

  it("menolak impor ulang tanpa --overwrite", () => {
    const folder = makeBook(parent, "test", "adopted");
    importBook(db, folder);
    expect(() => importBook(db, folder)).toThrow(/--overwrite/);
    expect(importBook(db, folder, { overwrite: true }).pageCount).toBe(2);
  });

  it("mencari tanpa harakat dan menemukan kata berimbuhan", () => {
    importBook(db, makeBook(parent, "test", "adopted"));
    const hits = search(db, "الدِّيمُقْرَاطِيَّة");
    expect(hits.map((h) => h.pdf_page).sort()).toEqual([1, 2]);
    expect(hits[0]).toMatchObject({ book: "test", adoption_status: "adopted" });
  });

  it("secara bawaan hanya mencari sumber berstatus adopted", () => {
    importBook(db, makeBook(parent, "other", "undetermined"));
    expect(search(db, "الديمقراطية")).toEqual([]);
    expect(search(db, "الديمقراطية", { adoptionStatus: ["undetermined"] })).toHaveLength(2);
  });

  it("membuang kata yang terlalu pendek dari kueri", () => {
    expect(buildQuery("لا")).toBeNull();
    expect(buildQuery("نظام كفر")).toBe('"نظام" "كفر"');
  });
});
