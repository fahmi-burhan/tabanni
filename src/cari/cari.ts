import type { DB } from "../db/koneksi.ts";
import { normalisasi } from "../teks/normalisasi.ts";

export type StatusTabanni = "tabanni" | "bukan_tabanni" | "belum_ditentukan";

export interface OpsiCari {
  /** Bawaan: hanya sumber berstatus tabanni (PRD §4.0). */
  statusTabanni?: StatusTabanni[];
  kitabSlug?: string;
  batas?: number;
}

export interface HasilCari {
  kitab: string;
  judul: string;
  jenis: string;
  statusTabanni: StatusTabanni;
  halamanPdf: number;
  halamanCetak: string | null;
  statusKoreksi: string;
  cuplikan: string;
}

/**
 * Menyusun kueri FTS5 dari kata kunci Arab.
 * Setiap kata menjadi frasa terpisah (semuanya wajib ada). Tokenizer trigram
 * butuh minimal 3 huruf, jadi kata yang lebih pendek dibuang.
 */
export function susunKueri(kataKunci: string): string | null {
  const kata = normalisasi(kataKunci)
    .split(" ")
    .map((k) => k.replace(/[^\p{L}\p{N}]/gu, ""))
    .filter((k) => [...k].length >= 3);
  if (kata.length === 0) return null;
  return kata.map((k) => `"${k}"`).join(" ");
}

export function cari(db: DB, kataKunci: string, opsi: OpsiCari = {}): HasilCari[] {
  const kueri = susunKueri(kataKunci);
  if (!kueri) return [];

  const status = opsi.statusTabanni ?? ["tabanni"];
  const tandaStatus = status.map(() => "?").join(", ");
  const filterKitab = opsi.kitabSlug ? "AND k.slug = ?" : "";
  const parameter: unknown[] = [kueri, ...status];
  if (opsi.kitabSlug) parameter.push(opsi.kitabSlug);
  parameter.push(opsi.batas ?? 10);

  return db
    .prepare(
      `SELECT k.slug AS kitab, k.judul, k.jenis, k.status_tabanni AS statusTabanni,
              h.halaman_pdf AS halamanPdf, h.halaman_cetak AS halamanCetak,
              h.status_koreksi AS statusKoreksi,
              snippet(halaman_fts, 0, '[', ']', ' … ', 64) AS cuplikan
       FROM halaman_fts
       JOIN halaman h ON h.id = halaman_fts.rowid
       JOIN edisi e ON e.id = h.edisi_id AND e.aktif = 1
       JOIN kitab k ON k.id = e.kitab_id
       WHERE halaman_fts MATCH ?
         AND k.status_tabanni IN (${tandaStatus})
         ${filterKitab}
       ORDER BY bm25(halaman_fts)
       LIMIT ?`,
    )
    .all(...parameter) as HasilCari[];
}
