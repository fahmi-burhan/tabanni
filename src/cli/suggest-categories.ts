/**
 * Memuat kategori dan usulan kategori soal-jawab (lihat src/answers/suggestions.ts).
 * Pemakaian: npm run suggest:categories -- <file.json>
 */
import { readFileSync } from "node:fs";
import { loadSuggestions, SuggestionFile } from "../answers/suggestions.ts";
import { openDatabase } from "../db/connection.ts";

const path = process.argv[2];
if (!path) {
  console.error("Pemakaian: npm run suggest:categories -- <file.json>");
  process.exit(1);
}
const file = SuggestionFile.parse(JSON.parse(readFileSync(path, "utf8")));
const db = openDatabase();
const result = loadSuggestions(db, file);
db.close();
console.log(`${result.categories_added} kategori baru, ${result.suggestions_added} usulan baru.`);
if (result.unknown_urls.length) console.warn(`${result.unknown_urls.length} soal-jawab tidak ditemukan:`, result.unknown_urls);
