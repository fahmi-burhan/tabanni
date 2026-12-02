import { parse as parseYaml } from "yaml";
import { z } from "zod";

const FrontmatterHalaman = z.object({
  halaman_pdf: z.number().int().positive(),
  halaman_cetak: z.union([z.number().int(), z.string().min(1), z.null()]),
  status: z.enum(["belum_dikoreksi", "sudah_dikoreksi"]),
  metode: z.string().optional(),
});

export interface Judul {
  tingkat: number;
  judul: string;
}

export interface HalamanFile {
  halamanPdf: number;
  halamanCetak: string | null;
  status: "belum_dikoreksi" | "sudah_dikoreksi";
  metode: string | null;
  teks: string;
  judul: Judul[];
}

const POLA_FRONTMATTER = /^﻿?---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/;
const POLA_JUDUL = /^(#{1,6})\s+(.+?)\s*$/;

/** Membaca satu file transkripsi halaman (format PRD §5.1). */
export function bacaHalaman(isiFile: string, namaFile: string): HalamanFile {
  const cocok = POLA_FRONTMATTER.exec(isiFile);
  if (!cocok) throw new Error(`${namaFile}: bagian atas (---) tidak ditemukan`);

  const hasil = FrontmatterHalaman.safeParse(parseYaml(cocok[1] ?? ""));
  if (!hasil.success) {
    throw new Error(`${namaFile}: bagian atas tidak valid: ${z.prettifyError(hasil.error)}`);
  }
  const meta = hasil.data;
  const teks = (cocok[2] ?? "").replace(/\r\n/g, "\n").trim();

  const judul: Judul[] = [];
  for (const baris of teks.split("\n")) {
    const j = POLA_JUDUL.exec(baris);
    if (j) judul.push({ tingkat: (j[1] ?? "#").length, judul: (j[2] ?? "").trim() });
  }

  return {
    halamanPdf: meta.halaman_pdf,
    halamanCetak: meta.halaman_cetak === null ? null : String(meta.halaman_cetak),
    status: meta.status,
    metode: meta.metode ?? null,
    teks,
    judul,
  };
}

/** Teks tanpa penanda markdown, sebagai bahan normalisasi pencarian. */
export function teksPolos(teks: string): string {
  return teks.replace(/^#{1,6}\s+/gm, "").replace(/\*\*/g, "");
}
