/**
 * Mengisi status tabanni soal-jawab (sementara, sebelum panel admin ada).
 * Pemakaian:
 *   npm run answer-status -- tabanni 12 15 40      (id tertentu)
 *   npm run answer-status -- not_tabanni 7
 *   npm run answer-status -- tabanni --all         (semua soal-jawab)
 */
import { parseArgs } from "node:util";
import { setAnswerStatus } from "../answers/query.ts";
import { openDatabase } from "../db/connection.ts";
import { TABANNI_STATUSES, type TabanniStatus } from "../importer/book-metadata.ts";

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { all: { type: "boolean", default: false } },
});

const [status, ...rest] = positionals;
const ids = rest.map(Number);
if (!status || !TABANNI_STATUSES.includes(status as TabanniStatus) || (!values.all && ids.length === 0) || ids.some(Number.isNaN)) {
  console.error(`Pemakaian: npm run answer-status -- <${TABANNI_STATUSES.join("|")}> <id...> | --all`);
  process.exit(1);
}

const db = openDatabase();
const changed = setAnswerStatus(db, status as TabanniStatus, values.all ? "all" : ids);
db.close();
console.log(`${changed} soal-jawab diubah menjadi ${status}.`);
