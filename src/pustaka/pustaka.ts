/**
 * Kueri baca untuk alat MCP: kategori, kitab, daftar isi, halaman, dan ayat.
 * Semua kueri hanya melihat edisi aktif (PRD §4.1).
 */
import { filterKitab, type Jenis, type OpsiCari, type StatusTabanni } from "../cari/cari.ts";
import type { DB } from "../db/koneksi.ts";
import { normalisasi } from "../teks/normalisasi.ts";

export interface Kategori {
  nama: string;
  deskripsi: string;
  jumlahKitab: number;
}

export function daftarKategori(db: DB): Kategori[] {
  return db
    .prepare(
      `SELECT kt.nama, kt.deskripsi, COUNT(kk.kitab_id) AS jumlahKitab
       FROM kategori kt LEFT JOIN kitab_kategori kk ON kk.kategori_id = kt.id
       GROUP BY kt.id ORDER BY kt.nama`,
    )
    .all() as Kategori[];
}

export interface Kitab {
  kitab: string;
  judul: string;
  judulAlternatif: string | null;
  penulis: string | null;
  deskripsi: string;
  jenis: Jenis;
  statusTabanni: StatusTabanni;
  kategori: string[];
  edisi: string;
  jumlahHalaman: number;
  belumDikoreksi: number;
}

export function daftarKitab(db: DB, opsi: Omit<OpsiCari, "batas"> = {}): Kitab[] {
  const filter = filterKitab(opsi);
  const baris = db
    .prepare(
      `SELECT k.slug AS kitab, k.judul, k.judul_alternatif AS judulAlternatif, k.penulis, k.deskripsi,
              k.jenis, k.status_tabanni AS statusTabanni, e.nama AS edisi,
              (SELECT group_concat(kt.nama, '|') FROM kitab_kategori kk JOIN kategori kt ON kt.id = kk.kategori_id
                WHERE kk.kitab_id = k.id) AS kategori,
              (SELECT COUNT(*) FROM halaman h WHERE h.edisi_id = e.id) AS jumlahHalaman,
              (SELECT COUNT(*) FROM halaman h WHERE h.edisi_id = e.id AND h.status_koreksi = 'belum_dikoreksi') AS belumDikoreksi
       FROM kitab k JOIN edisi e ON e.kitab_id = k.id AND e.aktif = 1
       WHERE ${filter.sql}
       ORDER BY k.judul`,
    )
    .all(...filter.parameter) as Array<Omit<Kitab, "kategori"> & { kategori: string | null }>;
  return baris.map((b) => ({ ...b, kategori: b.kategori ? b.kategori.split("|") : [] }));
}

/** Data dasar satu kitab beserta id edisi aktifnya, atau null bila tidak ada. */
function kitabAktif(db: DB, slug: string) {
  return db
    .prepare(
      `SELECT k.id, k.slug, k.judul, k.jenis, k.status_tabanni AS statusTabanni, e.id AS edisiId, e.nama AS edisi
       FROM kitab k JOIN edisi e ON e.kitab_id = k.id AND e.aktif = 1 WHERE k.slug = ?`,
    )
    .get(slug) as
    | { id: number; slug: string; judul: string; jenis: Jenis; statusTabanni: StatusTabanni; edisiId: number; edisi: string }
    | undefined;
}

export class TidakDitemukan extends Error {}

export interface Bab {
  judul: string;
  tingkat: number;
  halamanCetak: string | null;
  halamanPdf: number;
}

export function daftarIsi(db: DB, slug: string): { kitab: string; judul: string; bab: Bab[] } {
  const k = kitabAktif(db, slug);
  if (!k) throw new TidakDitemukan(`Kitab "${slug}" tidak ditemukan. Lihat daftar_kitab untuk slug yang benar.`);
  const bab = db
    .prepare(
      `SELECT b.judul, b.tingkat, h.halaman_cetak AS halamanCetak, h.halaman_pdf AS halamanPdf
       FROM bab b JOIN halaman h ON h.id = b.halaman_id WHERE b.edisi_id = ? ORDER BY b.urutan`,
    )
    .all(k.edisiId) as Bab[];
  return { kitab: k.slug, judul: k.judul, bab };
}

export interface Halaman {
  kitab: string;
  judul: string;
  jenis: Jenis;
  statusTabanni: StatusTabanni;
  edisi: string;
  halamanCetak: string | null;
  halamanPdf: number;
  statusKoreksi: string;
  teks: string;
  halamanSebelumnya: string | null;
  halamanBerikutnya: string | null;
}

/**
 * Membuka satu halaman. `halaman` adalah nomor cetak (PRD §4.1).
 * Halaman tanpa nomor cetak (mis. sampul) bisa dibuka dengan "pdf:<nomor>".
 */
export function bukaHalaman(db: DB, slug: string, halaman: string): Halaman {
  const k = kitabAktif(db, slug);
  if (!k) throw new TidakDitemukan(`Kitab "${slug}" tidak ditemukan. Lihat daftar_kitab untuk slug yang benar.`);

  const nomor = normalisasi(halaman.trim());
  const pdf = /^pdf:(\d+)$/i.exec(nomor);
  const h = (
    pdf
      ? db.prepare("SELECT * FROM halaman WHERE edisi_id = ? AND halaman_pdf = ?").get(k.edisiId, Number(pdf[1]))
      : db.prepare("SELECT * FROM halaman WHERE edisi_id = ? AND halaman_cetak = ?").get(k.edisiId, nomor)
  ) as
    | { halaman_pdf: number; halaman_cetak: string | null; status_koreksi: string; teks: string }
    | undefined;

  if (!h) {
    const rentang = db
      .prepare(
        `SELECT MIN(CAST(halaman_cetak AS INTEGER)) AS awal, MAX(CAST(halaman_cetak AS INTEGER)) AS akhir
         FROM halaman WHERE edisi_id = ? AND halaman_cetak IS NOT NULL`,
      )
      .get(k.edisiId) as { awal: number | null; akhir: number | null };
    throw new TidakDitemukan(
      `Halaman "${halaman}" tidak ada di "${slug}". Halaman cetak yang tersedia: ${rentang.awal ?? "-"}–${rentang.akhir ?? "-"}. ` +
        `Halaman tanpa nomor cetak bisa dibuka dengan "pdf:<nomor>".`,
    );
  }

  const tetangga = (arah: 1 | -1) =>
    (
      db
        .prepare(
          `SELECT halaman_cetak, halaman_pdf FROM halaman WHERE edisi_id = ? AND halaman_pdf = ?`,
        )
        .get(k.edisiId, h.halaman_pdf + arah) as { halaman_cetak: string | null; halaman_pdf: number } | undefined
    ) ?? null;
  const label = (t: { halaman_cetak: string | null; halaman_pdf: number } | null) =>
    t ? (t.halaman_cetak ?? `pdf:${t.halaman_pdf}`) : null;

  return {
    kitab: k.slug,
    judul: k.judul,
    jenis: k.jenis,
    statusTabanni: k.statusTabanni,
    edisi: k.edisi,
    halamanCetak: h.halaman_cetak,
    halamanPdf: h.halaman_pdf,
    statusKoreksi: h.status_koreksi,
    teks: h.teks,
    halamanSebelumnya: label(tetangga(-1)),
    halamanBerikutnya: label(tetangga(1)),
  };
}

export interface KutipanAyat {
  kitab: string;
  judul: string;
  statusTabanni: StatusTabanni;
  halamanCetak: string | null;
  halamanPdf: number;
  statusKoreksi: string;
  ayat: string;
}

/** Bagian teks di dalam ﴿ … ﴾ (penutup "}" juga diterima karena ada salah cetak). */
const POLA_AYAT = /﴿([^﴾}]*)[﴾}]/g;

/**
 * Mencari tempat sebuah ayat dikutip. Cocok bila potongan (tanpa harakat)
 * ada di dalam teks ayat pada halaman. Ayat yang terpotong di pergantian
 * halaman bisa terlewat.
 */
export function cariAyat(db: DB, potongan: string, opsi: Omit<OpsiCari, "batas"> & { batas?: number } = {}): KutipanAyat[] {
  const target = normalisasi(potongan).replace(/[^\p{L}\p{N} ]/gu, "").trim();
  if ([...target].length < 3) return [];
  const filter = filterKitab(opsi);
  const batas = opsi.batas ?? 20;

  const kandidat = db
    .prepare(
      `SELECT k.slug AS kitab, k.judul, k.status_tabanni AS statusTabanni,
              h.halaman_cetak AS halamanCetak, h.halaman_pdf AS halamanPdf,
              h.status_koreksi AS statusKoreksi, h.teks
       FROM halaman h
       JOIN edisi e ON e.id = h.edisi_id AND e.aktif = 1
       JOIN kitab k ON k.id = e.kitab_id
       WHERE h.teks LIKE '%﴿%' AND ${filter.sql}
       ORDER BY k.judul, h.halaman_pdf`,
    )
    .all(...filter.parameter) as Array<Omit<KutipanAyat, "ayat"> & { teks: string }>;

  const hasil: KutipanAyat[] = [];
  for (const h of kandidat) {
    for (const m of h.teks.matchAll(POLA_AYAT)) {
      const isi = m[1] ?? "";
      const isiNormal = normalisasi(isi).replace(/[^\p{L}\p{N} ]/gu, "").replace(/\s+/g, " ");
      if (isiNormal.includes(target)) {
        const { teks: _teks, ...meta } = h;
        hasil.push({ ...meta, ayat: `﴿${isi.trim()}﴾` });
        if (hasil.length >= batas) return hasil;
      }
    }
  }
  return hasil;
}
