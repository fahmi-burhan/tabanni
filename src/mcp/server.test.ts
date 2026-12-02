import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client, InMemoryTransport } from "@modelcontextprotocol/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { bukaDatabase, type DB } from "../db/koneksi.ts";
import { imporKitab } from "../impor/impor-kitab.ts";
import { buatServer, INSTRUKSI } from "./server.ts";

const md = (pdf: number, cetak: number | null, isi: string) =>
  `---\nhalaman_pdf: ${pdf}\nhalaman_cetak: ${cetak ?? "null"}\nstatus: belum_dikoreksi\n---\n\n${isi}\n`;

let induk: string;
let db: DB;
let client: Client;

beforeAll(async () => {
  induk = mkdtempSync(join(tmpdir(), "tabanni-mcp-"));
  const folder = join(induk, "uji");
  mkdirSync(join(folder, "halaman"), { recursive: true });
  writeFileSync(
    join(folder, "kitab.json"),
    JSON.stringify({
      slug: "uji",
      jenis: "buku",
      status_tabanni: "tabanni",
      judul: "كتاب الاختبار",
      kategori: [{ nama: "sistem pemerintahan", deskripsi: "nizham al-hukm" }],
      edisi: { nama: "edisi pdf" },
    }),
  );
  writeFileSync(join(folder, "halaman", "0001.md"), md(1, null, "# الديمقراطية نظام كفر"));
  writeFileSync(
    join(folder, "halaman", "0002.md"),
    md(2, 2, "قال تعالى:﴿فَلاَ وَرَبِّكَ لاَ يُؤْمِنُونَ حَتَّى يُحَكِّمُوكَ﴾ وهي الحريات العامة."),
  );
  writeFileSync(join(folder, "halaman", "0003.md"), md(3, 3, "## فصل\n\nوالحريات العامة أربع."));

  db = bukaDatabase(":memory:");
  imporKitab(db, folder);

  const [transportKlien, transportServer] = InMemoryTransport.createLinkedPair();
  await buatServer(db).connect(transportServer);
  client = new Client({ name: "uji", version: "1.0.0" });
  await client.connect(transportKlien);
});

afterAll(async () => {
  await client.close();
  db.close();
  rmSync(induk, { recursive: true, force: true });
});

async function panggil(name: string, args: Record<string, unknown> = {}) {
  const hasil = await client.callTool({ name, arguments: args });
  const teks = (hasil.content as Array<{ type: string; text: string }>)[0]?.text ?? "";
  return { isError: hasil.isError === true, teks, data: hasil.isError ? null : JSON.parse(teks) };
}

describe("server MCP tabanni", () => {
  it("mengirim instruksi dan enam alat hanya-baca", async () => {
    expect(client.getInstructions()).toBe(INSTRUKSI);
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual(
      ["buka_halaman", "cari", "cari_ayat", "daftar_isi", "daftar_kategori", "daftar_kitab"],
    );
    expect(tools.every((t) => t.annotations?.readOnlyHint === true)).toBe(true);
  });

  it("daftar_kategori dan daftar_kitab", async () => {
    expect((await panggil("daftar_kategori")).data).toEqual([
      { nama: "sistem pemerintahan", deskripsi: "nizham al-hukm", jumlahKitab: 1 },
    ]);
    const kitab = (await panggil("daftar_kitab", { kategori: "sistem pemerintahan" })).data;
    expect(kitab).toHaveLength(1);
    expect(kitab[0]).toMatchObject({ kitab: "uji", jumlahHalaman: 3, belumDikoreksi: 3, kategori: ["sistem pemerintahan"] });
    expect((await panggil("daftar_kitab", { status_tabanni: ["bukan_tabanni"] })).data).toEqual([]);
  });

  it("daftar_isi", async () => {
    const isi = (await panggil("daftar_isi", { kitab: "uji" })).data;
    expect(isi.bab).toEqual([
      { judul: "الديمقراطية نظام كفر", tingkat: 1, halamanCetak: null, halamanPdf: 1 },
      { judul: "فصل", tingkat: 2, halamanCetak: "3", halamanPdf: 3 },
    ]);
  });

  it("cari mengembalikan rujukan, dan catatan bila kosong", async () => {
    const { hasil } = (await panggil("cari", { kata_kunci: "الحريات العامة" })).data;
    expect(hasil.map((h: { halamanCetak: string }) => h.halamanCetak).sort()).toEqual(["2", "3"]);
    const kosong = (await panggil("cari", { kata_kunci: "اقتصاد" })).data;
    expect(kosong.hasil).toEqual([]);
    expect(kosong.catatan).toMatch(/bahasa Arab/);
  });

  it("buka_halaman memakai nomor cetak, angka Arab, atau pdf:<n>", async () => {
    const h = (await panggil("buka_halaman", { kitab: "uji", halaman: "٢" })).data;
    expect(h).toMatchObject({ halamanCetak: "2", halamanSebelumnya: "pdf:1", halamanBerikutnya: "3" });
    expect(h.teks).toContain("﴿فَلاَ وَرَبِّكَ");
    expect((await panggil("buka_halaman", { kitab: "uji", halaman: "pdf:1" })).data.halamanPdf).toBe(1);
  });

  it("buka_halaman memberi pesan yang jelas bila tidak ditemukan", async () => {
    const r = await panggil("buka_halaman", { kitab: "uji", halaman: 99 });
    expect(r.isError).toBe(true);
    expect(r.teks).toMatch(/2–3/);
    expect((await panggil("daftar_isi", { kitab: "tidak-ada" })).isError).toBe(true);
  });

  it("cari_ayat menemukan kutipan tanpa memedulikan harakat", async () => {
    const { hasil } = (await panggil("cari_ayat", { potongan_ayat: "فلا وربك لا يؤمنون" })).data;
    expect(hasil).toHaveLength(1);
    expect(hasil[0]).toMatchObject({ kitab: "uji", halamanCetak: "2" });
    expect(hasil[0].ayat).toBe("﴿فَلاَ وَرَبِّكَ لاَ يُؤْمِنُونَ حَتَّى يُحَكِّمُوكَ﴾");
  });
});
