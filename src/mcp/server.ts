import { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { cari } from "../cari/cari.ts";
import type { DB } from "../db/koneksi.ts";
import { bukaHalaman, cariAyat, daftarIsi, daftarKategori, daftarKitab, TidakDitemukan } from "../pustaka/pustaka.ts";

export const VERSI = "0.1.0";

/** Instruksi server: anjuran untuk AI klien (PRD §7). Klien tidak wajib mematuhinya. */
export const INSTRUKSI = `tabanni berisi kitab dan nasyrah berbahasa Arab dari satu aliran pemikiran.

Cara memakai alat:
- Kata kunci pencarian HARUS bahasa Arab. Kalau pertanyaan berbahasa Indonesia atau lainnya, terjemahkan dulu ke istilah Arab yang mungkin dipakai kitab. Setiap kata minimal 3 huruf. Kalau hasil kosong, coba sinonim atau bentuk kata lain.
- Setelah "cari", buka halaman yang relevan dengan "buka_halaman" sebelum mengutip, supaya kutipan utuh dan tepat.
- Secara bawaan hanya sumber berstatus "tabanni" yang dicari. Sumber berstatus lain hanya dipakai kalau pengguna memintanya, dan statusnya harus disebutkan.

Cara menyusun jawaban:
- Jawab dalam bahasa penanya.
- Pisahkan jawaban menjadi dua bagian berlabel jelas:
  1. "Dari kitab": kutipan Arab asli, terjemahannya, judul kitab, dan nomor halaman cetak. Hanya isi yang benar-benar ada di teks.
  2. "Analisis AI": penalaran dari prinsip-prinsip kitab untuk hal yang tidak dibahas langsung. Ini bukan perkataan penulis.
- Kalau halaman berstatus "belum_dikoreksi", beri catatan bahwa teksnya hasil transkripsi yang belum diperiksa manusia.
- Ini pandangan kitab, bukan fatwa dan bukan nasihat medis.`;

const StatusTabanniSkema = z
  .array(z.enum(["tabanni", "bukan_tabanni", "belum_ditentukan"]))
  .optional()
  .describe('Filter status tabanni. Kosongkan untuk bawaan ["tabanni"].');
const JenisSkema = z.enum(["buku", "nasyrah"]).optional().describe("Filter jenis publikasi.");

const HANYA_BACA = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false } as const;

function json(data: unknown) {
  return { content: [{ type: "text" as const, text: JSON.stringify(data, null, 2) }] };
}

function gagal(pesan: string) {
  return { content: [{ type: "text" as const, text: pesan }], isError: true };
}

/** Menjalankan handler dan mengubah TidakDitemukan menjadi hasil isError yang bisa dibaca AI. */
function aman<T>(fungsi: () => T) {
  try {
    return json(fungsi());
  } catch (err) {
    if (err instanceof TidakDitemukan) return gagal(err.message);
    throw err;
  }
}

export function buatServer(db: DB): McpServer {
  const server = new McpServer({ name: "tabanni", version: VERSI }, { instructions: INSTRUKSI });

  server.registerTool(
    "daftar_kategori",
    {
      title: "Daftar kategori",
      description: "Menampilkan semua kategori bidang (mis. sistem pemerintahan) beserta deskripsi dan jumlah kitabnya.",
      annotations: HANYA_BACA,
    },
    async () => json(daftarKategori(db)),
  );

  server.registerTool(
    "daftar_kitab",
    {
      title: "Daftar kitab",
      description:
        "Menampilkan kitab/nasyrah yang tersedia: slug (dipakai alat lain), judul Arab, penulis, jenis, status tabanni, kategori, jumlah halaman, dan jumlah halaman yang belum dikoreksi.",
      inputSchema: z.object({
        kategori: z.string().optional().describe("Nama kategori persis seperti di daftar_kategori."),
        jenis: JenisSkema,
        status_tabanni: StatusTabanniSkema,
      }),
      annotations: HANYA_BACA,
    },
    async ({ kategori, jenis, status_tabanni }) =>
      json(daftarKitab(db, { kategori, jenis, statusTabanni: status_tabanni })),
  );

  server.registerTool(
    "daftar_isi",
    {
      title: "Daftar isi kitab",
      description: "Menampilkan judul bab/subbab sebuah kitab beserta nomor halaman cetaknya.",
      inputSchema: z.object({ kitab: z.string().describe("Slug kitab dari daftar_kitab.") }),
      annotations: HANYA_BACA,
    },
    async ({ kitab }) => aman(() => daftarIsi(db, kitab)),
  );

  server.registerTool(
    "cari",
    {
      title: "Cari di kitab",
      description:
        "Mencari kata kunci BAHASA ARAB di teks kitab (tanpa memedulikan harakat, kata berimbuhan ikut cocok, setiap kata minimal 3 huruf). " +
        "Hasil berisi cuplikan teks yang sudah dinormalisasi (tanpa harakat); buka halamannya dengan buka_halaman untuk teks asli.",
      inputSchema: z.object({
        kata_kunci: z.string().min(1).describe("Kata kunci bahasa Arab, mis. الحريات العامة"),
        kitab: z.string().optional().describe("Batasi ke satu kitab (slug)."),
        kategori: z.string().optional().describe("Batasi ke satu kategori."),
        jenis: JenisSkema,
        status_tabanni: StatusTabanniSkema,
        batas: z.number().int().min(1).max(30).optional().describe("Jumlah hasil maksimum (bawaan 10)."),
      }),
      annotations: HANYA_BACA,
    },
    async ({ kata_kunci, kitab, kategori, jenis, status_tabanni, batas }) => {
      const hasil = cari(db, kata_kunci, { kitabSlug: kitab, kategori, jenis, statusTabanni: status_tabanni, batas });
      if (hasil.length === 0) {
        return json({
          hasil: [],
          catatan:
            "Tidak ada hasil. Pastikan kata kunci berbahasa Arab dan minimal 3 huruf per kata; coba sinonim atau bentuk kata lain.",
        });
      }
      return json({ hasil });
    },
  );

  server.registerTool(
    "buka_halaman",
    {
      title: "Buka halaman",
      description:
        "Mengambil teks lengkap satu halaman (asli, dengan harakat) beserta rujukan: judul kitab, nomor halaman cetak, status tabanni, dan status koreksi. " +
        "Teks memakai penanda: ﴿…﴾ ayat, «…» hadis, **…** cetak tebal, # judul.",
      inputSchema: z.object({
        kitab: z.string().describe("Slug kitab dari daftar_kitab."),
        halaman: z
          .union([z.string(), z.number()])
          .describe('Nomor halaman CETAK, mis. "11". Untuk halaman tanpa nomor (sampul) pakai "pdf:1".'),
      }),
      annotations: HANYA_BACA,
    },
    async ({ kitab, halaman }) => aman(() => bukaHalaman(db, kitab, String(halaman))),
  );

  server.registerTool(
    "cari_ayat",
    {
      title: "Cari kutipan ayat",
      description:
        "Mencari di mana sebuah ayat Al-Qur'an dikutip dalam kitab. Masukkan potongan lafaz ayat dalam bahasa Arab (harakat boleh ada atau tidak). " +
        "Belum mendukung pencarian dengan nama surah atau nomor ayat.",
      inputSchema: z.object({
        potongan_ayat: z.string().min(3).describe("Potongan lafaz ayat, mis. فلا وربك لا يؤمنون"),
        status_tabanni: StatusTabanniSkema,
      }),
      annotations: HANYA_BACA,
    },
    async ({ potongan_ayat, status_tabanni }) => {
      const hasil = cariAyat(db, potongan_ayat, { statusTabanni: status_tabanni });
      return json(hasil.length > 0 ? { hasil } : { hasil: [], catatan: "Ayat itu tidak ditemukan dikutip di kitab." });
    },
  );

  return server;
}
