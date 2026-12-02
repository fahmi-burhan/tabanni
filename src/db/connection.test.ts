import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Database from "better-sqlite3";
import { afterAll, describe, expect, it } from "vitest";
import { sourceSection } from "../answers/section.ts";
import { openDatabase } from "./connection.ts";

const dir = mkdtempSync(join(tmpdir(), "tabanni-db-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe("migrasi database", () => {
  it("menambah source_section ke database lama dan mengisinya dari URL", () => {
    const path = join(dir, "lama.db");
    const old = new Database(path);
    old.exec(`CREATE TABLE answers (
      id INTEGER PRIMARY KEY, source_url TEXT NOT NULL UNIQUE, title TEXT NOT NULL, question TEXT, answer TEXT,
      text TEXT NOT NULL, search_text TEXT NOT NULL, hijri_date TEXT, gregorian_date TEXT, index_date_text TEXT,
      pdf_url TEXT, tabanni_status TEXT NOT NULL DEFAULT 'undetermined', fetched_at TEXT NOT NULL,
      updated_at TEXT NOT NULL DEFAULT (datetime('now')))`);
    const add = old.prepare("INSERT INTO answers (source_url, title, text, search_text, fetched_at) VALUES (?, 't', 'x', 'x', 'now')");
    add.run("https://situs/ar/index.php/ameer/political-questions/1.html");
    add.run("https://situs/ar/index.php/ameer-hizb/ameer-cmo-site/2.html");
    old.close();

    const db = openDatabase(path);
    expect(db.prepare("SELECT source_section FROM answers ORDER BY id").all()).toEqual([
      { source_section: "political" },
      { source_section: "general" },
    ]);
    expect(db.prepare("SELECT COUNT(*) AS n FROM answer_categories").get()).toEqual({ n: 0 });
    db.close();
  });

  it("mengenali bagian situs dari URL", () => {
    expect(sourceSection("https://x/ar/index.php/ameer/jurisprudence-questions/9.html")).toBe("jurisprudence");
    expect(sourceSection("https://x/ar/index.php/ameer/ideological-questions/9.html")).toBe("ideological");
    expect(sourceSection("https://x/ar/index.php/q-a/9.html")).toBe("other");
  });
});
