import { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import type { DB } from "../db/connection.ts";
import { TABANNI_STATUSES, BOOK_TYPES, type TabanniStatus } from "../importer/book-metadata.ts";
import { findVerse, getPage, listBooks, listCategories, NotFoundError, tableOfContents } from "../library/library.ts";
import { getAnswer, searchAnswers } from "../answers/query.ts";
import { SOURCE_SECTIONS } from "../answers/section.ts";
import { search } from "../search/search.ts";

export const VERSION = "0.1.0";

/** Instruksi server: anjuran untuk AI klien (PRD §7). Klien tidak wajib mematuhinya. */
export const INSTRUCTIONS = `tabanni berisi kitab dan nashrah berbahasa Arab dari satu aliran pemikiran, serta arsip soal-jawab (جواب سؤال) dari situs resminya.

Istilah di data:
- type: "kitab" atau "nashrah".
- tabanni_status: "tabanni" = pendapat yang diadopsi (tabanni), "not_tabanni" = bukan tabanni, "undetermined" = belum ditentukan.
- review_status: "reviewed" = sudah dikoreksi manusia, "unreviewed" = hasil transkripsi yang belum dikoreksi.
- printed_page = nomor halaman cetak; selalu pakai ini saat menyebut rujukan.

Cara memakai alat:
- Kata kunci pencarian HARUS bahasa Arab. Kalau pertanyaan berbahasa Indonesia atau lainnya, terjemahkan dulu ke istilah Arab yang mungkin dipakai kitab. Setiap kata minimal 3 huruf. Kalau hasil kosong, coba sinonim atau bentuk kata lain.
- Hasil dengan partial_match: true hanya memuat sebagian kata kunci; periksa dulu apakah memang relevan.
- Setelah "search", buka halaman yang relevan dengan "get_page" sebelum mengutip, supaya kutipan utuh dan tepat.
- Untuk soal-jawab, pakai "search_answers" lalu "get_answer". Soal-jawab wajib dikutip utuh tanpa diubah dan selalu menyebut source_url-nya.
- Secara bawaan hanya sumber berstatus "tabanni" yang dicari. Sumber berstatus lain hanya dipakai kalau pengguna memintanya, dan statusnya harus disebutkan.

Cara menyusun jawaban:
- Jawab dalam bahasa penanya.
- Pisahkan jawaban menjadi dua bagian berlabel jelas:
  1. "Dari kitab": kutipan Arab asli, terjemahannya, judul kitab, dan nomor halaman cetak (untuk soal-jawab: judul, tanggal, dan source_url). Hanya isi yang benar-benar ada di teks.
  2. "Analisis AI": penalaran dari prinsip-prinsip kitab untuk hal yang tidak dibahas langsung. Ini bukan perkataan penulis.
- Kalau halaman berstatus "unreviewed", beri catatan bahwa teksnya hasil transkripsi yang belum diperiksa manusia.
- Ini pandangan kitab, bukan fatwa dan bukan nasihat medis.`;

const TabanniStatusInput = z
  .array(z.enum(TABANNI_STATUSES))
  .optional()
  .describe('Filter tabanni_status. Kosongkan untuk bawaan ["tabanni"].');
const TypeInput = z.enum(BOOK_TYPES).optional().describe('Filter jenis: "kitab" atau "nashrah".');

const READ_ONLY = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false } as const;

function json(data: unknown) {
  return { content: [{ type: "text" as const, text: JSON.stringify(data, null, 2) }] };
}

function failure(message: string) {
  return { content: [{ type: "text" as const, text: message }], isError: true };
}

const NO_RESULTS =
  "Tidak ada hasil. Pastikan kata kunci berbahasa Arab dan minimal 3 huruf per kata; coba sinonim atau bentuk kata lain.";
const MAX_LIMIT = 30;

/**
 * Hasil pencarian, atau catatan bila kosong. Bila sumber berstatus lain ternyata cocok,
 * AI diberi tahu jumlahnya supaya tidak menyimpulkan bahwa bahasannya memang tidak ada.
 */
function searchResult<T extends { tabanni_status: TabanniStatus }>(
  statuses: TabanniStatus[] | undefined,
  run: (statuses: TabanniStatus[] | undefined, limit?: number) => T[],
) {
  const results = run(statuses);
  if (results.length > 0) return json({ results });
  const searched = statuses?.length ? statuses : ["tabanni"];
  const others = TABANNI_STATUSES.filter((s) => !searched.includes(s));
  const hidden = others.length ? run(others, MAX_LIMIT) : [];
  if (hidden.length === 0) return json({ results: [], note: NO_RESULTS });
  const found = [...new Set(hidden.map((h) => h.tabanni_status))];
  const count = hidden.length === MAX_LIMIT ? `${MAX_LIMIT} atau lebih` : String(hidden.length);
  return json({
    results: [],
    note:
      `Tidak ada hasil berstatus ${searched.join("/")}, tetapi ada ${count} sumber lain yang cocok (tabanni_status: ${found.join(", ")}). ` +
      `Sampaikan ini ke pengguna, lalu cari lagi dengan tabanni_status ${JSON.stringify(found)} bila pengguna mau; statusnya harus disebutkan.`,
  });
}

/** Jumlah hasil pencarian untuk log; null untuk alat yang tidak mengembalikan daftar results. */
function countResults(result: ToolResult): number | null {
  try {
    const { results } = JSON.parse(result.content[0]?.text ?? "") as { results?: unknown };
    return Array.isArray(results) ? results.length : null;
  } catch {
    return null;
  }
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

/** Kait per panggilan alat, dipakai server HTTP untuk kuota dan log (PRD §8). */
export interface ToolGuard {
  /** Mengembalikan pesan penolakan, atau null bila panggilan boleh jalan. */
  before(tool: string, args: unknown): string | null;
  after(tool: string, args: unknown, isError: boolean, resultCount: number | null): void;
}

type ToolResult = { content: Array<{ type: "text"; text: string }>; isError?: boolean };

export function createServer(db: DB, options: { guard?: ToolGuard } = {}): McpServer {
  const server = new McpServer({ name: "tabanni", version: VERSION }, { instructions: INSTRUCTIONS });

  const guard = options.guard;
  if (guard) {
    // Bungkus setiap handler alat: cek kuota sebelum jalan, catat log sesudahnya.
    const register = server.registerTool.bind(server) as (...a: unknown[]) => unknown;
    (server as unknown as { registerTool: (...a: unknown[]) => unknown }).registerTool = (name, config, handler) => {
      const hasInput = Boolean((config as { inputSchema?: unknown }).inputSchema);
      const run = handler as (...a: unknown[]) => Promise<ToolResult>;
      return register(name, config, async (...a: unknown[]) => {
        const toolName = String(name);
        const args = hasInput ? a[0] : undefined;
        const refusal = guard.before(toolName, args);
        if (refusal) return failure(refusal);
        try {
          const result = await run(...a);
          guard.after(toolName, args, result.isError === true, countResults(result));
          return result;
        } catch (err) {
          guard.after(toolName, args, true, null);
          throw err;
        }
      });
    };
  }

  server.registerTool(
    "list_categories",
    {
      title: "Daftar kategori",
      description:
        "Menampilkan semua kategori bidang (mis. system of government) beserta deskripsi, jumlah kitab, dan jumlah soal-jawabnya. " +
        "Kategori yang sama dipakai untuk kitab dan soal-jawab. Menyaring dengan kategori induk (parent) ikut mencakup anak-anaknya.",
      annotations: READ_ONLY,
    },
    async () => json(listCategories(db)),
  );

  server.registerTool(
    "list_books",
    {
      title: "Daftar kitab",
      description:
        "Menampilkan kitab/nashrah yang tersedia: slug (dipakai alat lain), judul Arab, penulis, jenis, tabanni_status, kategori, jumlah halaman, dan jumlah halaman yang belum dikoreksi.",
      inputSchema: z.object({
        category: z.string().optional().describe("Nama kategori persis seperti di list_categories."),
        type: TypeInput,
        tabanni_status: TabanniStatusInput,
      }),
      annotations: READ_ONLY,
    },
    async ({ category, type, tabanni_status }) =>
      json(listBooks(db, { category, type, tabanniStatus: tabanni_status })),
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
        tabanni_status: TabanniStatusInput,
        limit: z.number().int().min(1).max(MAX_LIMIT).optional().describe("Jumlah hasil maksimum (bawaan 10)."),
      }),
      annotations: READ_ONLY,
    },
    async ({ query, book, category, type, tabanni_status, limit }) =>
      searchResult(tabanni_status, (tabanniStatus, max = limit) =>
        search(db, query, { book, category, type, tabanniStatus, limit: max }),
      ),
  );

  server.registerTool(
    "get_page",
    {
      title: "Buka halaman",
      description:
        "Mengambil teks lengkap satu halaman (asli, dengan harakat) beserta rujukan: judul kitab, nomor halaman cetak, tabanni_status, dan review_status. " +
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
        tabanni_status: TabanniStatusInput,
      }),
      annotations: READ_ONLY,
    },
    async ({ verse_text, tabanni_status }) => {
      const results = findVerse(db, verse_text, { tabanniStatus: tabanni_status });
      return json(results.length > 0 ? { results } : { results: [], note: "Ayat itu tidak ditemukan dikutip di kitab." });
    },
  );

  server.registerTool(
    "search_answers",
    {
      title: "Cari soal-jawab",
      description:
        "Mencari kata kunci BAHASA ARAB di arsip soal-jawab (جواب سؤال) situs resmi. Hasil berisi id, judul, tanggal, kategori, " +
        "bagian situs sumber (source_section), cuplikan, dan source_url; buka teks utuhnya dengan get_answer.",
      inputSchema: z.object({
        query: z.string().min(1).describe("Kata kunci bahasa Arab, mis. الكفاح السياسي"),
        year_from: z.number().int().min(1990).max(2100).optional().describe("Tahun Masehi paling awal."),
        year_to: z.number().int().min(1990).max(2100).optional().describe("Tahun Masehi paling akhir."),
        category: z.string().optional().describe("Nama kategori persis seperti di list_categories."),
        source_section: z
          .enum(SOURCE_SECTIONS)
          .optional()
          .describe(
            'Bagian situs sumber: "political" (soal politik), "jurisprudence" (soal fikih), "ideological" (soal pemikiran), ' +
              '"general" (halaman soal-jawab umum, topik campuran), "other".',
          ),
        tabanni_status: TabanniStatusInput,
        limit: z.number().int().min(1).max(MAX_LIMIT).optional().describe("Jumlah hasil maksimum (bawaan 10)."),
      }),
      annotations: READ_ONLY,
    },
    async ({ query, year_from, year_to, category, source_section, tabanni_status, limit }) =>
      searchResult(tabanni_status, (tabanniStatus, max = limit) =>
        searchAnswers(db, query, {
          tabanniStatus,
          yearFrom: year_from,
          yearTo: year_to,
          category,
          sourceSection: source_section,
          limit: max,
        }),
      ),
  );

  server.registerTool(
    "get_answer",
    {
      title: "Buka soal-jawab",
      description:
        "Mengambil teks utuh satu soal-jawab: judul, tanggal Hijriah dan Masehi, tabanni_status, kategori, source_section, source_url, " +
        "pertanyaan, jawaban, dan teks lengkap. " +
        "Kutip apa adanya dan sebutkan source_url.",
      inputSchema: z.object({ id: z.number().int().positive().describe("id dari search_answers.") }),
      annotations: READ_ONLY,
    },
    async ({ id }) => safely(() => getAnswer(db, id)),
  );

  return server;
}
