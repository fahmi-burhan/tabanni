import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { DB } from "../db/koneksi.ts";
import { normalisasi } from "../teks/normalisasi.ts";
import { bacaHalaman, teksPolos, type HalamanFile } from "./baca-halaman.ts";
import { MetadataKitab } from "./metadata.ts";

export interface HasilImpor {
  slug: string;
  edisiId: number;
  jumlahHalaman: number;
  jumlahBab: number;
  belumDikoreksi: number;
}

export interface OpsiImpor {
  /** Izinkan menimpa halaman edisi yang sudah ada di database. */
  timpa?: boolean;
}

/** Membaca kitab.json dan semua halaman/NNNN.md dari folder satu kitab. */
export function bacaFolderKitab(folder: string): { meta: MetadataKitab; halaman: HalamanFile[] } {
  const fileMeta = join(folder, "kitab.json");
  if (!existsSync(fileMeta)) throw new Error(`Tidak ada ${fileMeta}`);
  const hasilMeta = MetadataKitab.safeParse(JSON.parse(readFileSync(fileMeta, "utf8")));
  if (!hasilMeta.success) throw new Error(`kitab.json tidak valid: ${hasilMeta.error.message}`);

  const folderHalaman = join(folder, "halaman");
  const namaFile = readdirSync(folderHalaman).filter((f) => /^\d{4}\.md$/.test(f)).sort();
  if (namaFile.length === 0) throw new Error(`Tidak ada file halaman di ${folderHalaman}`);

  const halaman = namaFile.map((f) => {
    const h = bacaHalaman(readFileSync(join(folderHalaman, f), "utf8"), f);
    if (h.halamanPdf !== Number(f.slice(0, 4))) {
      throw new Error(`${f}: halaman_pdf (${h.halamanPdf}) tidak sama dengan nama file`);
    }
    return h;
  });
  return { meta: hasilMeta.data, halaman };
}

/** Memasukkan satu kitab ke database dalam satu transaksi. */
export function imporKitab(db: DB, folder: string, opsi: OpsiImpor = {}): HasilImpor {
  const { meta, halaman } = bacaFolderKitab(folder);

  const jalankan = db.transaction((): HasilImpor => {
    db.prepare(
      `INSERT INTO kitab (slug, jenis, status_tabanni, judul, judul_alternatif, penulis, deskripsi)
       VALUES (@slug, @jenis, @status_tabanni, @judul, @judul_alternatif, @penulis, @deskripsi)
       ON CONFLICT(slug) DO UPDATE SET
         jenis = excluded.jenis, status_tabanni = excluded.status_tabanni, judul = excluded.judul,
         judul_alternatif = excluded.judul_alternatif, penulis = excluded.penulis,
         deskripsi = excluded.deskripsi, diubah = datetime('now')`,
    ).run({
      slug: meta.slug,
      jenis: meta.jenis,
      status_tabanni: meta.status_tabanni,
      judul: meta.judul,
      judul_alternatif: meta.judul_alternatif ?? null,
      penulis: meta.penulis ?? null,
      deskripsi: meta.deskripsi,
    });
    const kitabId = (db.prepare("SELECT id FROM kitab WHERE slug = ?").get(meta.slug) as { id: number }).id;

    // Kategori: buat bila belum ada, lalu ganti hubungan kitab-kategori.
    db.prepare("DELETE FROM kitab_kategori WHERE kitab_id = ?").run(kitabId);
    for (const k of meta.kategori) {
      db.prepare(
        `INSERT INTO kategori (nama, deskripsi) VALUES (?, ?)
         ON CONFLICT(nama) DO UPDATE SET deskripsi = CASE WHEN excluded.deskripsi <> '' THEN excluded.deskripsi ELSE deskripsi END`,
      ).run(k.nama, k.deskripsi ?? "");
      const kategoriId = (db.prepare("SELECT id FROM kategori WHERE nama = ?").get(k.nama) as { id: number }).id;
      db.prepare("INSERT INTO kitab_kategori (kitab_id, kategori_id) VALUES (?, ?)").run(kitabId, kategoriId);
    }

    // Edisi.
    const e = meta.edisi;
    db.prepare(
      `INSERT INTO edisi (kitab_id, nama, penerbit, tahun, file_pdf) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(kitab_id, nama) DO UPDATE SET penerbit = excluded.penerbit, tahun = excluded.tahun, file_pdf = excluded.file_pdf`,
    ).run(kitabId, e.nama, e.penerbit ?? null, e.tahun ?? null, e.file_pdf ?? null);
    const edisiId = (
      db.prepare("SELECT id FROM edisi WHERE kitab_id = ? AND nama = ?").get(kitabId, e.nama) as { id: number }
    ).id;
    if (e.aktif) {
      db.prepare("UPDATE edisi SET aktif = 0 WHERE kitab_id = ? AND id <> ?").run(kitabId, edisiId);
      db.prepare("UPDATE edisi SET aktif = 1 WHERE id = ?").run(edisiId);
    }

    // Halaman: setelah panel admin berjalan, database menjadi sumber kebenaran (PRD §11),
    // jadi menimpa halaman yang sudah ada harus diminta secara sadar.
    const sudahAda = (db.prepare("SELECT COUNT(*) AS n FROM halaman WHERE edisi_id = ?").get(edisiId) as { n: number }).n;
    if (sudahAda > 0 && !opsi.timpa) {
      throw new Error(
        `Edisi "${e.nama}" sudah punya ${sudahAda} halaman di database. Pakai --timpa untuk menggantinya (koreksi di database akan hilang).`,
      );
    }
    db.prepare("DELETE FROM halaman WHERE edisi_id = ?").run(edisiId);

    const tambahHalaman = db.prepare(
      `INSERT INTO halaman (edisi_id, halaman_pdf, halaman_cetak, teks, teks_normal, status_koreksi, metode)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    );
    const tambahBab = db.prepare(
      "INSERT INTO bab (edisi_id, halaman_id, judul, tingkat, urutan) VALUES (?, ?, ?, ?, ?)",
    );
    let urutanBab = 0;
    for (const h of halaman) {
      const info = tambahHalaman.run(
        edisiId,
        h.halamanPdf,
        h.halamanCetak,
        h.teks,
        normalisasi(teksPolos(h.teks)),
        h.status,
        h.metode,
      );
      for (const j of h.judul) {
        tambahBab.run(edisiId, Number(info.lastInsertRowid), j.judul, j.tingkat, ++urutanBab);
      }
    }

    return {
      slug: meta.slug,
      edisiId,
      jumlahHalaman: halaman.length,
      jumlahBab: urutanBab,
      belumDikoreksi: halaman.filter((h) => h.status === "belum_dikoreksi").length,
    };
  });

  return jalankan();
}
