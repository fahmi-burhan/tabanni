/**
 * Memuat daftar kategori dan usulan kategori soal-jawab dari file JSON.
 * Kategori yang belum ada dibuat; yang sudah ada hanya dilengkapi bagian kosongnya (isian admin tidak ditimpa).
 * Usulan baru berlaku setelah disetujui admin di panel.
 */
import { z } from "zod";
import type { DB } from "../db/connection.ts";
import { TABANNI_STATUSES } from "../importer/book-metadata.ts";

export const SuggestionFile = z.object({
  categories: z
    .array(
      z.object({
        name: z.string().min(1),
        description: z.string().default(""),
        /** Nama kategori induk; harus lebih dulu di daftar. */
        parent: z.string().optional(),
        answer_status: z.enum(TABANNI_STATUSES).optional(),
      }),
    )
    .default([]),
  answers: z.array(z.object({ source_url: z.string(), categories: z.array(z.string()).min(1) })).default([]),
});

export interface SuggestionResult {
  categories_added: number;
  suggestions_added: number;
  unknown_urls: string[];
}

export function loadSuggestions(db: DB, file: z.infer<typeof SuggestionFile>): SuggestionResult {
  const categoryId = (name: string) => {
    const row = db.prepare("SELECT id FROM categories WHERE name = ?").get(name) as { id: number } | undefined;
    if (!row) throw new Error(`Kategori "${name}" tidak ada.`);
    return row.id;
  };
  return db.transaction(() => {
    const result: SuggestionResult = { categories_added: 0, suggestions_added: 0, unknown_urls: [] };
    for (const c of file.categories) {
      result.categories_added += db.prepare("INSERT OR IGNORE INTO categories (name) VALUES (?)").run(c.name).changes;
      db.prepare(
        `UPDATE categories SET description = CASE WHEN description = '' THEN ? ELSE description END,
                parent_id = COALESCE(parent_id, ?), answer_status = COALESCE(answer_status, ?) WHERE name = ?`,
      ).run(c.description, c.parent ? categoryId(c.parent) : null, c.answer_status ?? null, c.name);
    }
    const findAnswer = db.prepare("SELECT id FROM answers WHERE source_url = ?");
    const suggest = db.prepare(
      `INSERT OR IGNORE INTO answer_category_suggestions (answer_id, category_id)
       SELECT @answer, @category WHERE NOT EXISTS
         (SELECT 1 FROM answer_categories WHERE answer_id = @answer AND category_id = @category)`,
    );
    for (const a of file.answers) {
      const row = findAnswer.get(a.source_url) as { id: number } | undefined;
      if (!row) {
        result.unknown_urls.push(a.source_url);
        continue;
      }
      for (const name of a.categories) {
        result.suggestions_added += suggest.run({ answer: row.id, category: categoryId(name) }).changes;
      }
    }
    return result;
  })();
}
