import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { cari, susunKueri } from "../cari/cari.ts";
import { bukaDatabase, type DB } from "../db/koneksi.ts";
import { bacaHalaman } from "./baca-halaman.ts";
import { imporKitab } from "./impor-kitab.ts";

function halamanMd(pdf: number, cetak: number | null, status: string, isi: string): string {
  return `---\nhalaman_pdf: ${pdf}\nhalaman_cetak: ${cetak ?? "null"}\nstatus: ${status}\nmetode: transkripsi_claude\n---\n\n${isi}\n`;
}

function buatKitab(induk: string, slug: string, statusTabanni: string): string {
  const folder = join(induk, slug);
  mkdirSync(join(folder, "halaman"), { recursive: true });
  writeFileSync(
    join(folder, "kitab.json"),
    JSON.stringify({
      slug,
      jenis: "buku",
      status_tabanni: statusTabanni,
      judul: `كتاب ${slug}`,
      kategori: [{ nama: "sistem pemerintahan" }],
      edisi: { nama: "edisi pdf", aktif: true },
    }),
  );
  writeFileSync(
    join(folder, "halaman", "0001.md"),
    halamanMd(1, null, "sudah_dikoreksi", "# الدّيمُقراطيّة نظامُ كُفْر\n\nمن منشورات حزب التحرير"),
  );
  writeFileSync(
    join(folder, "halaman", "0002.md"),
    halamanMd(2, 2, "belum_dikoreksi", "● والديمقراطية نظام حكم وضعه البشر، **ولا علاقة له بوحي**."),
  );
  return folder;
}

describe("bacaHalaman", () => {
  it("membaca bagian atas, teks, dan judul", () => {
    const h = bacaHalaman(halamanMd(1, null, "sudah_dikoreksi", "# عنوان\n\nنص"), "0001.md");
    expect(h).toMatchObject({ halamanPdf: 1, halamanCetak: null, status: "sudah_dikoreksi" });
    expect(h.judul).toEqual([{ tingkat: 1, judul: "عنوان" }]);
    expect(h.teks).toBe("# عنوان\n\nنص");
  });

  it("menolak status yang tidak dikenal", () => {
    expect(() => bacaHalaman(halamanMd(1, 1, "selesai", "نص"), "0001.md")).toThrow(/tidak valid/);
  });
});

describe("imporKitab + cari", () => {
  let induk: string;
  let db: DB;

  beforeEach(() => {
    induk = mkdtempSync(join(tmpdir(), "tabanni-"));
    db = bukaDatabase(":memory:");
  });
  afterEach(() => {
    db.close();
    rmSync(induk, { recursive: true, force: true });
  });

  it("memasukkan halaman, bab, dan kategori", () => {
    const hasil = imporKitab(db, buatKitab(induk, "uji", "tabanni"));
    expect(hasil).toMatchObject({ jumlahHalaman: 2, jumlahBab: 1, belumDikoreksi: 1 });
    const kategori = db.prepare("SELECT nama FROM kategori").all();
    expect(kategori).toEqual([{ nama: "sistem pemerintahan" }]);
  });

  it("menolak impor ulang tanpa --timpa", () => {
    const folder = buatKitab(induk, "uji", "tabanni");
    imporKitab(db, folder);
    expect(() => imporKitab(db, folder)).toThrow(/--timpa/);
    expect(imporKitab(db, folder, { timpa: true }).jumlahHalaman).toBe(2);
  });

  it("mencari tanpa harakat dan menemukan kata berimbuhan", () => {
    imporKitab(db, buatKitab(induk, "uji", "tabanni"));
    const hasil = cari(db, "الدِّيمُقْرَاطِيَّة");
    expect(hasil.map((h) => h.halamanPdf).sort()).toEqual([1, 2]);
    expect(hasil[0]).toMatchObject({ kitab: "uji", statusTabanni: "tabanni" });
  });

  it("secara bawaan hanya mencari sumber berstatus tabanni", () => {
    imporKitab(db, buatKitab(induk, "lain", "belum_ditentukan"));
    expect(cari(db, "الديمقراطية")).toEqual([]);
    expect(cari(db, "الديمقراطية", { statusTabanni: ["belum_ditentukan"] })).toHaveLength(2);
  });

  it("membuang kata yang terlalu pendek dari kueri", () => {
    expect(susunKueri("لا")).toBeNull();
    expect(susunKueri("نظام كفر")).toBe('"نظام" "كفر"');
  });
});
