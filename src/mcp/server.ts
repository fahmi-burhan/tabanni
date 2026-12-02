import { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import type { DB } from "../db/connection.ts";
import { ADOPTION_STATUSES, BOOK_TYPES } from "../importer/book-metadata.ts";
import { findVerse, getPage, listBooks, listCategories, NotFoundError, tableOfContents } from "../library/library.ts";
import { search } from "../search/search.ts";

export const VERSION = "0.1.0";

/** Instruksi server: anjuran untuk AI klien (PRD §7). Klien tidak wajib mematuhinya. */
export const INSTRUCTIONS = `tabanni berisi kitab dan nasyrah berbahasa Arab dari satu aliran pemikiran.

Istilah di data:
- type: "book" = buku, "leaflet" = nasyrah.
- adoption_status: "adopted" = tabanni (pendapat yang diadopsi), "not_adopted" = bukan tabanni, "undetermined" = belum ditentukan.
- review_status: "reviewed" = sudah dikoreksi manusia, "unreviewed" = hasil transkripsi yang belum dikoreksi.
- printed_page = nomor halaman cetak; selalu pakai ini saat menyebut rujukan.

Cara memakai alat:
- Kata kunci pencarian HARUS bahasa Arab. Kalau pertanyaan berbahasa Indonesia atau lainnya, terjemahkan dulu ke istilah Arab yang mungkin dipakai kitab. Setiap kata minimal 3 huruf. Kalau hasil kosong, coba sinonim atau bentuk kata lain.
- Setelah "search", buka halaman yang relevan dengan "get_page" sebelum mengutip, supaya kutipan utuh dan tepat.
- Secara bawaan hanya sumber "adopted" (tabanni) yang dicari. Sumber berstatus lain hanya dipakai kalau pengguna memintanya, dan statusnya harus disebutkan.

Cara menyusun jawaban:
- Jawab dalam bahasa penanya.
- Pisahkan jawaban menjadi dua bagian berlabel jelas:
  1. "Dari kitab": kutipan Arab asli, terjemahannya, judul kitab, dan nomor halaman cetak. Hanya isi yang benar-benar ada di teks.
  2. "Analisis AI": penalaran dari prinsip-prinsip kitab untuk hal yang tidak dibahas langsung. Ini bukan perkataan penulis.
- Kalau halaman berstatus "unreviewed", beri catatan bahwa teksnya hasil transkripsi yang belum diperiksa manusia.
- Ini pandangan kitab, bukan fatwa dan bukan nasihat medis.`;

const AdoptionStatusInput = z
  .array(z.enum(ADOPTION_STATUSES))
  .optional()
  .describe('Filter adoption_status (tabanni). Kosongkan untuk bawaan ["adopted"].');
const TypeInput = z.enum(BOOK_TYPES).optional().describe('Filter jenis: "book" (buku) atau "leaflet" (nasyrah).');

const READ_ONLY = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false } as const;

function json(data: unknown) {
  return { content: [{ type: "text" as const, text: JSON.stringify(data, null, 2) }] };
}

function failure(message: string) {
  return { content: [{ type: "text" as const, text: message }], isError: true };
}

/** Menjalankan handler dan mengubah NotFoundError menjadi hasil isError yang bisa dibaca AI. */
function safely<T>(fn: () => T) {
  try {
    return json(fn());
  } catch (err) {
    if (err instanceof NotFoundError) return failure(err.message);
    throw err;
  }
}

export function createServer(db: DB): McpServer {
  const server = new McpServer({ name: "tabanni", version: VERSION }, { instructions: INSTRUCTIONS });

  server.registerTool(
    "list_categories",
    {
      title: "Daftar kategori",
      description: "Menampilkan semua kategori bidang (mis. sistem pemerintahan) beserta deskripsi dan jumlah kitabnya.",
      annotations: READ_ONLY,
    },
    async () => json(listCategories(db)),
  );

  server.registerTool(
    "list_books",
    {
      title: "Daftar kitab",
      description:
        "Menampilkan kitab/nasyrah yang tersedia: slug (dipakai alat lain), judul Arab, penulis, jenis, adoption_status, kategori, jumlah halaman, dan jumlah halaman yang belum dikoreksi.",
      inputSchema: z.object({
        category: z.string().optional().describe("Nama kategori persis seperti di list_categories."),
        type: TypeInput,
        adoption_status: AdoptionStatusInput,
      }),
      annotations: READ_ONLY,
    },
    async ({ category, type, adoption_status }) =>
      json(listBooks(db, { category, type, adoptionStatus: adoption_status })),
  );

  server.registerTool(
    "get_table_of_contents",
    {
      title: "Daftar isi kitab",
      description: "Menampilkan judul bab/subbab sebuah kitab beserta nomor halaman cetaknya.",
      inputSchema: z.object({ book: z.string().describe("Slug kitab dari list_books.") }),
      annotations: READ_ONLY,
    },
    async ({ book }) => safely(() => tableOfContents(db, book)),
  );

  server.registerTool(
    "search",
    {
      title: "Cari di kitab",
      description:
        "Mencari kata kunci BAHASA ARAB di teks kitab (tanpa memedulikan harakat, kata berimbuhan ikut cocok, setiap kata minimal 3 huruf). " +
        "Hasil berisi cuplikan teks yang sudah dinormalisasi (tanpa harakat); buka halamannya dengan get_page untuk teks asli.",
      inputSchema: z.object({
        query: z.string().min(1).describe("Kata kunci bahasa Arab, mis. الحريات العامة"),
        book: z.string().optional().describe("Batasi ke satu kitab (slug)."),
        category: z.string().optional().describe("Batasi ke satu kategori."),
        type: TypeInput,
        adoption_status: AdoptionStatusInput,
        limit: z.number().int().min(1).max(30).optional().describe("Jumlah hasil maksimum (bawaan 10)."),
      }),
      annotations: READ_ONLY,
    },
    async ({ query, book, category, type, adoption_status, limit }) => {
      const results = search(db, query, { book, category, type, adoptionStatus: adoption_status, limit });
      if (results.length === 0) {
        return json({
          results: [],
          note: "Tidak ada hasil. Pastikan kata kunci berbahasa Arab dan minimal 3 huruf per kata; coba sinonim atau bentuk kata lain.",
        });
      }
      return json({ results });
    },
  );

  server.registerTool(
    "get_page",
    {
      title: "Buka halaman",
      description:
        "Mengambil teks lengkap satu halaman (asli, dengan harakat) beserta rujukan: judul kitab, nomor halaman cetak, adoption_status, dan review_status. " +
        "Teks memakai penanda: ﴿…﴾ ayat, «…» hadis, **…** cetak tebal, # judul.",
      inputSchema: z.object({
        book: z.string().describe("Slug kitab dari list_books."),
        page: z
          .union([z.string(), z.number()])
          .describe('Nomor halaman CETAK, mis. "11". Untuk halaman tanpa nomor (sampul) pakai "pdf:1".'),
      }),
      annotations: READ_ONLY,
    },
    async ({ book, page }) => safely(() => getPage(db, book, String(page))),
  );

  server.registerTool(
    "find_verse",
    {
      title: "Cari kutipan ayat",
      description:
        "Mencari di mana sebuah ayat Al-Qur'an dikutip dalam kitab. Masukkan potongan lafaz ayat dalam bahasa Arab (harakat boleh ada atau tidak). " +
        "Belum mendukung pencarian dengan nama surah atau nomor ayat.",
      inputSchema: z.object({
        verse_text: z.string().min(3).describe("Potongan lafaz ayat, mis. فلا وربك لا يؤمنون"),
        adoption_status: AdoptionStatusInput,
      }),
      annotations: READ_ONLY,
    },
    async ({ verse_text, adoption_status }) => {
      const results = findVerse(db, verse_text, { adoptionStatus: adoption_status });
      return json(results.length > 0 ? { results } : { results: [], note: "Ayat itu tidak ditemukan dikutip di kitab." });
    },
  );

  return server;
}
