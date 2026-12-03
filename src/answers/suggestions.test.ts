import { beforeEach, describe, expect, it } from "vitest";
import { listAnswersForAdmin } from "../admin/answers-service.ts";
import { listCategoriesForAdmin } from "../admin/catalog-service.ts";
import { openDatabase, type DB } from "../db/connection.ts";
import { decideSuggestions } from "./query.ts";
import { loadSuggestions, SuggestionFile } from "./suggestions.ts";

let db: DB;
const file = SuggestionFile.parse({
  categories: [
    { name: "jurisprudence", description: "Fikih" },
    { name: "worship", parent: "jurisprudence", description: "Ibadah" },
    { name: "social system", answer_status: "tabanni" },
  ],
  answers: [
    { source_url: "u1", categories: ["worship", "social system"] },
    { source_url: "u2", categories: ["social system"] },
    { source_url: "u3", categories: ["social system"] },
    { source_url: "hilang", categories: ["worship"] },
  ],
});
const category = (name: string) => listCategoriesForAdmin(db).find((c) => c.name === name)!;
const statuses = () => db.prepare("SELECT tabanni_status FROM answers ORDER BY id").pluck().all();

beforeEach(() => {
  db = openDatabase(":memory:");
  const add = db.prepare("INSERT INTO answers (source_url, title, text, search_text, fetched_at) VALUES (?, 't', 'x', 'x', 'now')");
  for (const u of ["u1", "u2", "u3"]) add.run(u);
});

describe("usulan kategori soal-jawab", () => {
  it("dimuat sebagai usulan, tanpa menimpa isian admin", () => {
    db.prepare("INSERT INTO categories (name, description) VALUES ('worship', 'isian admin')").run();
    expect(loadSuggestions(db, file)).toEqual({ categories_added: 2, suggestions_added: 4, unknown_urls: ["hilang"] });
    expect(category("worship")).toMatchObject({
      description: "isian admin",
      parent_id: category("jurisprudence").id,
      suggestion_count: 1,
      answer_count: 0,
    });
    expect(statuses()).toEqual(["undetermined", "undetermined", "undetermined"]);
    expect(listAnswersForAdmin(db, { suggested: category("social system").id }).total).toBe(3);
  });

  it("disetujui: kategori terpasang dan status mengikuti kategori, kecuali yang sudah ditentukan admin", () => {
    loadSuggestions(db, file);
    db.prepare("UPDATE answers SET tabanni_status = 'not_tabanni' WHERE source_url = 'u2'").run();
    expect(decideSuggestions(db, category("social system").id, false, [3])).toBe(1);
    expect(decideSuggestions(db, category("social system").id, true)).toBe(2);
    expect(statuses()).toEqual(["tabanni", "not_tabanni", "undetermined"]);
    expect(category("social system")).toMatchObject({ answer_count: 2, suggestion_count: 0 });

    // Usulan yang ditolak atau sudah dipasang tidak muncul lagi saat file dimuat ulang.
    expect(loadSuggestions(db, file).suggestions_added).toBe(0);

    decideSuggestions(db, category("worship").id, true);
    expect(category("jurisprudence").answer_count).toBe(1);
    expect(listAnswersForAdmin(db, { category: category("jurisprudence").id }).total).toBe(1);
  });
});
