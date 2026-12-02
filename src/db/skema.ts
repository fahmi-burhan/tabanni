/**
 * Skema database tabanni (PRD §6). Tabel soal-jawab dan akses ditambahkan di fase berikutnya.
 * Semua pernyataan memakai IF NOT EXISTS supaya aman dijalankan berulang.
 */
export const SKEMA = `
CREATE TABLE IF NOT EXISTS kategori (
  id        INTEGER PRIMARY KEY,
  nama      TEXT NOT NULL UNIQUE,
  deskripsi TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS kitab (
  id               INTEGER PRIMARY KEY,
  slug             TEXT NOT NULL UNIQUE,
  jenis            TEXT NOT NULL CHECK (jenis IN ('buku', 'nasyrah')),
  status_tabanni   TEXT NOT NULL DEFAULT 'belum_ditentukan'
                   CHECK (status_tabanni IN ('tabanni', 'bukan_tabanni', 'belum_ditentukan')),
  judul            TEXT NOT NULL,
  judul_alternatif TEXT,
  penulis          TEXT,
  deskripsi        TEXT NOT NULL DEFAULT '',
  dibuat           TEXT NOT NULL DEFAULT (datetime('now')),
  diubah           TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS kitab_kategori (
  kitab_id    INTEGER NOT NULL REFERENCES kitab(id) ON DELETE CASCADE,
  kategori_id INTEGER NOT NULL REFERENCES kategori(id) ON DELETE CASCADE,
  PRIMARY KEY (kitab_id, kategori_id)
);

CREATE TABLE IF NOT EXISTS edisi (
  id       INTEGER PRIMARY KEY,
  kitab_id INTEGER NOT NULL REFERENCES kitab(id) ON DELETE CASCADE,
  nama     TEXT NOT NULL,
  penerbit TEXT,
  tahun    TEXT,
  file_pdf TEXT,
  aktif    INTEGER NOT NULL DEFAULT 0 CHECK (aktif IN (0, 1)),
  UNIQUE (kitab_id, nama)
);
-- Hanya satu edisi aktif per kitab.
CREATE UNIQUE INDEX IF NOT EXISTS edisi_satu_aktif ON edisi(kitab_id) WHERE aktif = 1;

CREATE TABLE IF NOT EXISTS halaman (
  id             INTEGER PRIMARY KEY,
  edisi_id       INTEGER NOT NULL REFERENCES edisi(id) ON DELETE CASCADE,
  halaman_pdf    INTEGER NOT NULL,
  halaman_cetak  TEXT,
  teks           TEXT NOT NULL,
  teks_normal    TEXT NOT NULL,
  status_koreksi TEXT NOT NULL DEFAULT 'belum_dikoreksi'
                 CHECK (status_koreksi IN ('belum_dikoreksi', 'sudah_dikoreksi')),
  metode         TEXT,
  dikoreksi_pada TEXT,
  UNIQUE (edisi_id, halaman_pdf)
);
CREATE INDEX IF NOT EXISTS halaman_cetak_idx ON halaman(edisi_id, halaman_cetak);

CREATE TABLE IF NOT EXISTS bab (
  id         INTEGER PRIMARY KEY,
  edisi_id   INTEGER NOT NULL REFERENCES edisi(id) ON DELETE CASCADE,
  halaman_id INTEGER NOT NULL REFERENCES halaman(id) ON DELETE CASCADE,
  judul      TEXT NOT NULL,
  tingkat    INTEGER NOT NULL CHECK (tingkat BETWEEN 1 AND 6),
  urutan     INTEGER NOT NULL
);

-- Indeks pencarian kata kunci atas teks yang sudah dinormalisasi.
-- Tokenizer trigram mencocokkan potongan kata, sehingga "الديمقراطيه" juga
-- menemukan "والديمقراطيه", "بالديمقراطيه", dst. (imbuhan Arab menempel pada kata).
CREATE VIRTUAL TABLE IF NOT EXISTS halaman_fts USING fts5(
  teks_normal,
  content = 'halaman',
  content_rowid = 'id',
  tokenize = 'trigram'
);

CREATE TRIGGER IF NOT EXISTS halaman_fts_tambah AFTER INSERT ON halaman BEGIN
  INSERT INTO halaman_fts(rowid, teks_normal) VALUES (new.id, new.teks_normal);
END;
CREATE TRIGGER IF NOT EXISTS halaman_fts_hapus AFTER DELETE ON halaman BEGIN
  INSERT INTO halaman_fts(halaman_fts, rowid, teks_normal) VALUES ('delete', old.id, old.teks_normal);
END;
CREATE TRIGGER IF NOT EXISTS halaman_fts_ubah AFTER UPDATE OF teks_normal ON halaman BEGIN
  INSERT INTO halaman_fts(halaman_fts, rowid, teks_normal) VALUES ('delete', old.id, old.teks_normal);
  INSERT INTO halaman_fts(rowid, teks_normal) VALUES (new.id, new.teks_normal);
END;
`;
