import { parseArgs } from "node:util";
import { cari } from "../cari/cari.ts";
import { bukaDatabase } from "../db/koneksi.ts";

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    semua: { type: "boolean", default: false },
    kitab: { type: "string" },
    batas: { type: "string", default: "10" },
  },
});

const kataKunci = positionals.join(" ");
if (!kataKunci) {
  console.error('Pemakaian: npm run cari -- "<kata kunci Arab>" [--semua] [--kitab slug] [--batas 10]');
  process.exit(1);
}

const db = bukaDatabase();
const hasil = cari(db, kataKunci, {
  statusTabanni: values.semua ? ["tabanni", "bukan_tabanni", "belum_ditentukan"] : undefined,
  kitabSlug: values.kitab,
  batas: Number(values.batas),
});
db.close();

if (hasil.length === 0) {
  console.log("Tidak ada hasil.");
} else {
  for (const h of hasil) {
    console.log(`\n${h.judul} — hal. ${h.halamanCetak ?? "-"} (pdf ${h.halamanPdf}) [${h.statusTabanni}, ${h.statusKoreksi}]`);
    console.log(`  ${h.cuplikan}`);
  }
  console.log(`\n${hasil.length} hasil.`);
}
