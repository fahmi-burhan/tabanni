import { parseArgs } from "node:util";
import { openDatabase } from "../db/connection.ts";
import { ADOPTION_STATUSES } from "../importer/book-metadata.ts";
import { search } from "../search/search.ts";

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    all: { type: "boolean", default: false },
    book: { type: "string" },
    limit: { type: "string", default: "10" },
  },
});

const keywords = positionals.join(" ");
if (!keywords) {
  console.error('Pemakaian: npm run search -- "<kata kunci Arab>" [--all] [--book slug] [--limit 10]');
  process.exit(1);
}

const db = openDatabase();
const hits = search(db, keywords, {
  adoptionStatus: values.all ? [...ADOPTION_STATUSES] : undefined,
  book: values.book,
  limit: Number(values.limit),
});
db.close();

if (hits.length === 0) {
  console.log("Tidak ada hasil.");
} else {
  for (const h of hits) {
    console.log(`\n${h.title} — hal. ${h.printed_page ?? "-"} (pdf ${h.pdf_page}) [${h.adoption_status}, ${h.review_status}]`);
    console.log(`  ${h.snippet}`);
  }
  console.log(`\n${hits.length} hasil.`);
}
