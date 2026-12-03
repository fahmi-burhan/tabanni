/**
 * Skema database tabanni (PRD §6). Tabel soal-jawab dan akses ditambahkan di fase berikutnya.
 * Semua pernyataan memakai IF NOT EXISTS supaya aman dijalankan berulang.
 *
 * Istilah: books = kitab dan nashrah, type = jenis (kitab/nashrah),
 * tabanni_status = status tabanni (tabanni/not_tabanni/undetermined),
 * printed_page = halaman cetak, review_status = status koreksi.
 */
export const SCHEMA = `
CREATE TABLE IF NOT EXISTS categories (
  id          INTEGER PRIMARY KEY,
  name        TEXT NOT NULL UNIQUE,
  description TEXT NOT NULL DEFAULT '',
  -- Kategori induk (satu tingkat). Menyaring induk ikut mencakup anak-anaknya.
  parent_id   INTEGER REFERENCES categories(id) ON DELETE SET NULL,
  -- Status tabanni yang otomatis diberikan ke soal-jawab "undetermined" saat kategori ini dipasang.
  answer_status TEXT
);

CREATE TABLE IF NOT EXISTS books (
  id              INTEGER PRIMARY KEY,
  slug            TEXT NOT NULL UNIQUE,
  type            TEXT NOT NULL CHECK (type IN ('kitab', 'nashrah')),
  tabanni_status TEXT NOT NULL DEFAULT 'undetermined'
                  CHECK (tabanni_status IN ('tabanni', 'not_tabanni', 'undetermined')),
  title           TEXT NOT NULL,
  alt_title       TEXT,
  author          TEXT,
  description     TEXT NOT NULL DEFAULT '',
  created_at      TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at      TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS book_categories (
  book_id     INTEGER NOT NULL REFERENCES books(id) ON DELETE CASCADE,
  category_id INTEGER NOT NULL REFERENCES categories(id) ON DELETE CASCADE,
  PRIMARY KEY (book_id, category_id)
);

CREATE TABLE IF NOT EXISTS editions (
  id        INTEGER PRIMARY KEY,
  book_id   INTEGER NOT NULL REFERENCES books(id) ON DELETE CASCADE,
  name      TEXT NOT NULL,
  publisher TEXT,
  year      TEXT,
  pdf_file  TEXT,
  is_active INTEGER NOT NULL DEFAULT 0 CHECK (is_active IN (0, 1)),
  UNIQUE (book_id, name)
);
-- Hanya satu edisi aktif per kitab.
CREATE UNIQUE INDEX IF NOT EXISTS editions_one_active ON editions(book_id) WHERE is_active = 1;

CREATE TABLE IF NOT EXISTS pages (
  id            INTEGER PRIMARY KEY,
  edition_id    INTEGER NOT NULL REFERENCES editions(id) ON DELETE CASCADE,
  pdf_page      INTEGER NOT NULL,
  printed_page  TEXT,
  text          TEXT NOT NULL,
  search_text   TEXT NOT NULL,
  review_status TEXT NOT NULL DEFAULT 'unreviewed'
                CHECK (review_status IN ('unreviewed', 'reviewed')),
  method        TEXT,
  reviewed_at   TEXT,
  UNIQUE (edition_id, pdf_page)
);
CREATE INDEX IF NOT EXISTS pages_printed_idx ON pages(edition_id, printed_page);

-- Riwayat isi halaman sebelum diubah dari panel admin (untuk membatalkan koreksi).
CREATE TABLE IF NOT EXISTS page_revisions (
  id            INTEGER PRIMARY KEY,
  page_id       INTEGER NOT NULL REFERENCES pages(id) ON DELETE CASCADE,
  text          TEXT NOT NULL,
  review_status TEXT NOT NULL,
  saved_at      TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS page_revisions_page_idx ON page_revisions(page_id, saved_at);

CREATE TABLE IF NOT EXISTS chapters (
  id         INTEGER PRIMARY KEY,
  edition_id INTEGER NOT NULL REFERENCES editions(id) ON DELETE CASCADE,
  page_id    INTEGER NOT NULL REFERENCES pages(id) ON DELETE CASCADE,
  title      TEXT NOT NULL,
  level      INTEGER NOT NULL CHECK (level BETWEEN 1 AND 6),
  position   INTEGER NOT NULL
);

-- Soal-jawab dari situs resmi (PRD §4.2). Teks disimpan apa adanya; source_url wajib dikutip.
CREATE TABLE IF NOT EXISTS answers (
  id              INTEGER PRIMARY KEY,
  source_url      TEXT NOT NULL UNIQUE,
  title           TEXT NOT NULL,
  question        TEXT,
  answer          TEXT,
  text            TEXT NOT NULL,
  search_text     TEXT NOT NULL,
  hijri_date      TEXT,
  gregorian_date  TEXT,
  index_date_text TEXT,
  pdf_url         TEXT,
  tabanni_status  TEXT NOT NULL DEFAULT 'undetermined'
                  CHECK (tabanni_status IN ('tabanni', 'not_tabanni', 'undetermined')),
  source_section  TEXT,
  fetched_at      TEXT NOT NULL,
  updated_at      TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS answers_date_idx ON answers(gregorian_date);

-- Kategori soal-jawab memakai daftar kategori yang sama dengan kitab (PRD §9).
CREATE TABLE IF NOT EXISTS answer_categories (
  answer_id   INTEGER NOT NULL REFERENCES answers(id) ON DELETE CASCADE,
  category_id INTEGER NOT NULL REFERENCES categories(id) ON DELETE CASCADE,
  PRIMARY KEY (answer_id, category_id)
);
CREATE INDEX IF NOT EXISTS answer_categories_category_idx ON answer_categories(category_id);

-- Usulan kategori (mis. dari AI). Baru berlaku setelah disetujui admin; yang ditolak disimpan supaya tidak diusulkan lagi.
CREATE TABLE IF NOT EXISTS answer_category_suggestions (
  answer_id   INTEGER NOT NULL REFERENCES answers(id) ON DELETE CASCADE,
  category_id INTEGER NOT NULL REFERENCES categories(id) ON DELETE CASCADE,
  is_rejected INTEGER NOT NULL DEFAULT 0 CHECK (is_rejected IN (0, 1)),
  created_at  TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (answer_id, category_id)
);
CREATE INDEX IF NOT EXISTS answer_category_suggestions_idx ON answer_category_suggestions(category_id, is_rejected);

-- Riwayat pemeriksaan soal-jawab baru di situs (fetch:answers); error terisi bila pemeriksaan gagal.
CREATE TABLE IF NOT EXISTS answer_checks (
  id         INTEGER PRIMARY KEY,
  added      INTEGER NOT NULL,
  failed     INTEGER NOT NULL,
  error      TEXT,
  checked_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE VIRTUAL TABLE IF NOT EXISTS answers_fts USING fts5(
  search_text,
  content = 'answers',
  content_rowid = 'id',
  tokenize = 'trigram'
);
CREATE TRIGGER IF NOT EXISTS answers_fts_insert AFTER INSERT ON answers BEGIN
  INSERT INTO answers_fts(rowid, search_text) VALUES (new.id, new.search_text);
END;
CREATE TRIGGER IF NOT EXISTS answers_fts_delete AFTER DELETE ON answers BEGIN
  INSERT INTO answers_fts(answers_fts, rowid, search_text) VALUES ('delete', old.id, old.search_text);
END;
CREATE TRIGGER IF NOT EXISTS answers_fts_update AFTER UPDATE OF search_text ON answers BEGIN
  INSERT INTO answers_fts(answers_fts, rowid, search_text) VALUES ('delete', old.id, old.search_text);
  INSERT INTO answers_fts(rowid, search_text) VALUES (new.id, new.search_text);
END;

-- Indeks pencarian kata kunci atas teks yang sudah dinormalisasi.
-- Tokenizer trigram mencocokkan potongan kata, sehingga "الديمقراطيه" juga
-- menemukan "والديمقراطيه", "بالديمقراطيه", dst. (imbuhan Arab menempel pada kata).
CREATE VIRTUAL TABLE IF NOT EXISTS pages_fts USING fts5(
  search_text,
  content = 'pages',
  content_rowid = 'id',
  tokenize = 'trigram'
);

CREATE TRIGGER IF NOT EXISTS pages_fts_insert AFTER INSERT ON pages BEGIN
  INSERT INTO pages_fts(rowid, search_text) VALUES (new.id, new.search_text);
END;
CREATE TRIGGER IF NOT EXISTS pages_fts_delete AFTER DELETE ON pages BEGIN
  INSERT INTO pages_fts(pages_fts, rowid, search_text) VALUES ('delete', old.id, old.search_text);
END;
CREATE TRIGGER IF NOT EXISTS pages_fts_update AFTER UPDATE OF search_text ON pages BEGIN
  INSERT INTO pages_fts(pages_fts, rowid, search_text) VALUES ('delete', old.id, old.search_text);
  INSERT INTO pages_fts(rowid, search_text) VALUES (new.id, new.search_text);
END;
`;
