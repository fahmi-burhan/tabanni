# PRD — tabanni (server MCP kitab)

> Status: **v1, disetujui pemilik** (2026-12-02). Format transkripsi (§5.1) difinalkan setelah uji fase 1.

## 1. Ringkasan
tabanni adalah server MCP yang memberi akses ke 20+ kitab Arab satu aliran dan ke arsip soal-jawab di situs resmi. Klien AI yang dipakai orang (Claude, ChatGPT, Gemini, dan nanti aplikasi pihak ketiga) memanggil server ini untuk mencari teks, membuka halaman, dan mengambil rujukan lengkap (kitab, halaman). Penalaran dan jawaban dikerjakan oleh AI di sisi klien, bukan oleh server.

Server dilengkapi panel admin web untuk mengoreksi teks dan mengelola data.

## 2. Tujuan versi 1
- Beberapa penguji bisa memakai tabanni dari Claude Desktop/claude.ai, ChatGPT, dan Gemini, masing-masing dengan akses pribadi yang bisa dicabut.
- Setiap teks yang dikeluarkan selalu membawa rujukan: judul kitab, nomor halaman cetak, dan status koreksi.
- Admin bisa mengoreksi teks halaman sambil melihat gambar aslinya, serta mengelola kategori, kitab, edisi, dan akses.

### Bukan bagian versi 1
- Kerangka berpikir per bidang (ditunda ke fase akhir).
- Pencarian makna/embedding (fase terpisah setelah pencarian kata kunci berjalan).
- OAuth, langganan, pembayaran.
- Berita atau fakta baru.
- Server yang menjawab sendiri memakai LLM.

## 3. Pengguna dan peran
| Peran | Siapa | Akses |
|---|---|---|
| Admin | pemilik proyek | panel admin penuh, termasuk gambar halaman asli |
| Penguji | beberapa orang | hanya alat MCP, lewat URL atau token pribadi |
| Klien AI | Claude, ChatGPT, Gemini, aplikasi pihak ketiga | memanggil alat MCP atas nama penguji |

## 4. Sumber data

### 4.0 Istilah: jenis dan status tabanni
- Di dokumen ini, **"kitab"** berarti satu publikasi PDF, apa pun jenisnya.
- **Jenis** (`type`) publikasi PDF ada dua: `kitab` dan `nashrah`. Istilah ini tidak diterjemahkan.
- **Status tabanni** (`tabanni_status`) berlaku untuk setiap kitab/nashrah dan setiap soal-jawab: `tabanni`, `not_tabanni` (bukan tabanni), atau `undetermined` (belum ditentukan). Kata "tabanni" tidak diterjemahkan. Status ini **diisi manual oleh admin** dan tidak pernah ditebak oleh sistem atau AI. Data baru selalu masuk dengan status `undetermined`.
- Status tabanni selalu ikut dalam setiap keluaran MCP, supaya AI klien bisa membedakan pendapat yang diadopsi dari yang tidak.
- Dalam pencarian, secara bawaan **hanya sumber berstatus `tabanni`** yang dicari. Sumber `not_tabanni` dan `undetermined` hanya muncul kalau diminta lewat filter.

### 4.0.1 Judul dan slug
- `title`: judul Arab **persis seperti di sumbernya**, tidak diubah.
- `alt_title`: transliterasi Latin judul, misalnya "Nuqtat al-Intilaq li-Hizb al-Tahrir".
- `slug` (nama folder `data/books/<slug>/` dan file `data/pdf/<slug>.pdf`): transliterasi judul dalam kebab case ASCII, maksimal 80 karakter dipotong di batas kata. Aturannya mengikuti repo rijaal (`GLOSSARY.md`):
  - ث=th, ش=sh, خ=kh, ذ=dh, غ=gh;
  - ع dan ء dibuang;
  - huruf sejenis tidak dibedakan: ت/ط=t, س/ص=s, د/ض=d, ز/ظ=z, ح/ه=h;
  - harakat ditulis a/i/u, madd satu vokal, diftong aw/ay, ya nisbah iy, tasydid menggandakan huruf;
  - ة = h pada kata tunggal, t pada mudhaf;
  - ال = al-.

### 4.1 Kitab (PDF)
- Satu PDF per kitab/nashrah. Kitab berjilid diperlakukan sebagai kitab terpisah dengan judulnya sendiri dan tidak ditautkan sebagai seri.
- Contoh yang sudah diperiksa (`Democratya.pdf`, 22 halaman): PDF digital buatan Acrobat 1999 dengan font Arab lama non-Unicode. Teks tidak bisa disalin dengan benar, tapi halamannya bisa dirender menjadi gambar yang sangat bersih. Kitab lain kurang lebih sama.
- Ciri isi: satu kolom; ayat ber-harakat penuh di dalam ﴿﴾; hadis di dalam «»; banyak kashida (ـ); nomor halaman cetak berangka Arab (٢, ٣, ...) di bawah halaman; halaman sampul tidak bernomor.
- Rujukan halaman **mengikuti nomor yang tercetak di gambar**. Nomor halaman PDF tetap disimpan untuk keperluan internal.
- Edisi: hanya **edisi terbaru** yang bisa dicari lewat MCP. Edisi lama disimpan dan dikelola admin saja.

### 4.2 Rujukan web: soal-jawab
- Sumbernya halaman indeks "فهرس أجوبة أسئلة لأمير حزب التحرير" di hizb-ut-tahrir.info. Per 2026-12-02 ada **828 entri** (2003 sampai sekarang), dikelompokkan per tahun.
- Setiap halaman soal-jawab berisi: judul, tanggal Hijriah dan Masehi, penanya (kadang ada), blok السؤال, blok الجواب, tanda tangan, dan kadang file PDF.
- Ketentuan situs: boleh dikutip dan disebarkan **asal teksnya utuh, tidak dipotong atau diubah, dan sumbernya disebut**. Karena itu, keluaran MCP untuk soal-jawab wajib menyertakan URL sumber, dan teksnya disimpan apa adanya.
- Cara pengambilan: **skrip otomatis** membaca indeks, lalu membuka tiap halaman satu per satu dengan jeda. Skrip bisa dijalankan ulang untuk mengambil entri baru saja.
- Entri yang mengarah ke domain lain (mis. hizbuttahrir.today) **ikut diambil kalau strukturnya bisa dibaca**. Kalau tidak, entri itu dicatat dalam daftar untuk ditangani manual.

## 5. Alur data kitab
1. **Render**: tiap halaman PDF dirender menjadi PNG abu-abu 200 DPI (Python + PyMuPDF), sekitar 230 KB per halaman.
2. **Transkripsi**: dikerjakan **Claude di aplikasi desktop ini**, halaman per halaman, tanpa layanan OCR berbayar. Hasilnya satu file teks per halaman (format di §5.1).
3. **Impor**: skrip memasukkan file halaman ke database dan membuat versi teks yang dinormalisasi untuk pencarian.
4. **Koreksi**: admin memeriksa setiap halaman di panel (teks di sebelah gambar), lalu menandai statusnya. Semua halaman dicek, bertahap.

Setiap halaman punya status koreksi (`review_status`): belum dikoreksi (`unreviewed`) atau sudah dikoreksi (`reviewed`). Status ini ikut dikirim di keluaran MCP.

### 5.1 Format file transkripsi (final, diuji pada 4 halaman Democratya)
- Satu folder per kitab: `data/books/<slug>/`, berisi `book.json` (metadata), `pages/NNNN.md` (transkripsi), dan `images/NNNN.png` (gambar halaman). Nomor file = urutan halaman PDF.
- Bagian atas file halaman berisi:
  - `pdf_page`;
  - `printed_page` (`null` kalau tidak tercetak, misalnya sampul);
  - `review_status` (`unreviewed` / `reviewed`);
  - `method` (misalnya `claude_transcription`).
- Isi ditulis **persis seperti cetakan**, termasuk ejaan dan harakat yang tidak lazim. Kesalahan cetak tidak diperbaiki.
- Kashida tidak ditulis. Nomor halaman yang tercetak juga tidak ditulis di isi, hanya di bagian atas.
- Satu paragraf cetak = satu baris. Antarparagraf dipisah satu baris kosong.
- Penanda:
  - Judul/subjudul memakai `#` / `##`. Dari sini daftar isi dibuat.
  - Ayat tetap di dalam ﴿﴾. Pemisah antar-ayat (ornamen) ditulis `۞`. Keterangan surah yang tercetak ditulis sebagai baris tersendiri.
  - Hadis tetap di dalam «».
  - Kalimat tebal yang bukan ayat atau hadis ditulis `**...**`.
  - Garis panjang yang berfungsi sebagai tanda kurung ditulis `—`.
  - Tanda ● di awal paragraf dipertahankan.
  - Catatan kaki ditulis `[^1]`.
  - Angka mengikuti cetakan (angka Arab ١٢٣).

### 5.2 Normalisasi untuk pencarian
Teks tampilan tetap asli. Versi pencarian dibuat terpisah:
- hapus harakat dan kashida;
- seragamkan أ إ آ ٱ → ا;
- seragamkan ى → ي dan ة → ه;
- ubah angka Arab ke angka Latin.

## 6. Model data (garis besar)
Semua nama teknis (tabel, kolom, nilai status, perintah, alat MCP) memakai **bahasa Inggris**, **kecuali** istilah `tabanni` dan jenis `kitab`/`nashrah`, yang tetap dipakai apa adanya. Nama kategori ditulis dalam bahasa Inggris (mis. `system of government`). Teks untuk manusia (pesan, deskripsi alat, dokumen) tetap berbahasa Indonesia.

- **categories** (kategori): `name` (bahasa Inggris), `description`. Contoh: `system of government`, `economy`, `education`. Ditentukan admin.
- **books** (kitab dan nashrah): `type` (`kitab`/`nashrah`), `tabanni_status`, `title` (Arab), `alt_title`, `author`, `description`. Hubungan ke kategori lewat **book_categories**; satu kitab boleh masuk **lebih dari satu kategori**.
- **editions** (edisi): milik satu kitab; `publisher`, `year`, `pdf_file`, `is_active` (hanya satu per kitab).
- **pages** (halaman): milik edisi; `pdf_page`, `printed_page`, `text` (asli), `search_text` (dinormalisasi), `review_status`, `method`, `reviewed_at`.
- **chapters** (bab/daftar isi): `title`, `level`, `page_id`, `position`.
- **answers** (soal-jawab): `tabanni_status`, `title`, `question`, `answer`, `text` (utuh), `search_text`, `hijri_date`, `gregorian_date`, `index_date_text`, `pdf_url`, `source_url`, `fetched_at`. Indeks pencarian `answers_fts` (trigram). Kategori soal-jawab menyusul.
- **access_tokens** (akses, fase 5): nama pemegang, hash token, aktif/dicabut, kuota harian, dibuat.
- **access_logs** (log akses, fase 5): token, alat yang dipanggil, parameter ringkas, waktu.
- Pencarian kata kunci memakai SQLite FTS5 (`pages_fts`) dengan tokenizer **trigram** atas `search_text`, supaya kata berimbuhan (و، ف، ب، ال) ikut cocok. Kata kunci minimal 3 huruf.

Perintah npm: `import <slug> [--overwrite]`, `search "<kata kunci>" [--all] [--book] [--limit]`, `fetch:answers [--limit] [--delay]`, `import:answers`, `answer-status <status> <id...>|--all`, `mcp`, `test:mcp`, `test`, `typecheck`.

Soal-jawab (fase 4): `fetch:answers` mengunduh indeks lalu halaman yang belum ada di database (jeda 2 detik). Sejak 2026-12-03 dijalankan cron di VPS setiap Senin 05.00 WIB; hasilnya dicatat di tabel `answer_checks` dan ditampilkan di panel Soal-jawab. Soal-jawab baru berstatus `undetermined`; yang dari bagian politik situs otomatis diusulkan masuk "political analysis". Halaman yang gagal 3 kali tidak dicoba lagi. HTML mentah disimpan terkompres di `data/answers/raw/`, sehingga `import:answers` bisa mengurai ulang tanpa mengunduh lagi. Entri yang gagal diunduh atau diurai dicatat di `data/answers/skipped.json`. Impor ulang tidak mengubah `tabanni_status` yang sudah diisi. Sebelum panel admin ada, status diisi dengan `answer-status`.

## 7. Alat MCP versi 1
Semua keluaran berbahasa Arab sesuai sumbernya, plus metadata rujukan. AI di sisi klien yang menerjemahkan dan menjawab dalam bahasa penanya.

| Alat | Masukan | Keluaran |
|---|---|---|
| `list_categories` | – | nama dan deskripsi kategori |
| `list_books` | `category`, `type`, `tabanni_status` (semua opsional) | judul, jenis, status tabanni, penulis, deskripsi, kategori, jumlah halaman |
| `get_table_of_contents` | `book` | daftar bab beserta halaman cetak |
| `search` | `query` **bahasa Arab**; `book`/`category`/`type`/`tabanni_status`/`limit` (opsional) | potongan teks yang cocok + kitab + jenis + status tabanni + halaman cetak + status koreksi |
| `get_page` | `book`, `page` (halaman cetak, atau `pdf:<n>`) | teks satu halaman penuh + rujukan + status tabanni + status koreksi |
| `find_verse` | `verse_text` (potongan lafaz ayat; nama surah:ayat menyusul) | tempat ayat itu dikutip di kitab |
| `search_answers` | kata kunci Arab, rentang tahun, kategori, bagian sumber, status tabanni (opsional) | judul, tanggal, status tabanni, kategori, bagian sumber, potongan teks, URL |
| `get_answer` | id | teks utuh + tanggal + status tabanni + kategori + bagian sumber + URL sumber |

Catatan:
- Pencarian v1 hanya kata kunci bahasa Arab. Deskripsi alat meminta AI klien menerjemahkan pertanyaan berbahasa Indonesia ke kata kunci Arab sebelum memanggil `search`. Pencarian makna menyusul.
- Server juga mengirim **instruksi server** ke klien: bedakan "Dari kitab" dan "Analisis AI", sertakan rujukan, bukan fatwa. Ini sifatnya anjuran; klien tidak wajib mematuhi.
- Teks halaman penuh boleh dikeluarkan. Penangkal pengunduhan massal adalah kuota dan log.

## 8. Akses dan keamanan
- **Klien web** (Claude, ChatGPT, Gemini): URL rahasia per orang, `https://<domain>/mcp/<token>`, dan di klien dipilih "tanpa autentikasi".
- **Aplikasi pihak ketiga dan klien CLI**: header `Authorization: Bearer <token>`.
- Token hanya disimpan dalam bentuk hash. Admin bisa membuat, mencabut, dan mengganti token.
- Kuota panggilan per token per hari, diatur admin. Nilai bawaannya **300 panggilan per hari**.
- Setiap panggilan dicatat di log. Log tidak menyimpan token.
- Panel admin punya login sendiri (satu akun admin) dan pembatasan percobaan login.
- OAuth dikerjakan nanti, sebelum dibuka untuk publik.
- Risiko yang diterima: URL rahasia yang bocor bisa dipakai orang lain sampai dicabut.

Implementasi (fase 5):
- Server: `npm start` (Express 5 + `createMcpHandler` SDK MCP v2), endpoint `/mcp/<token>`, `/mcp` (Bearer), dan `/health`.
- Token, kuota, dan log disimpan di database terpisah `access.db` (tabel `access_tokens`, `access_logs`). Database konten tetap hanya-baca dan boleh diganti saat sinkronisasi.
- Token berbentuk `tbn_…`. Yang disimpan hanya hash SHA-256-nya. Kuota dihitung per hari UTC, dari jumlah panggilan alat.
- Kelola token: `npm run token -- create "Nama" [--quota n] | list | revoke <id> | quota <id> <n>`.
- Kirim data ke VPS: `npm run sync:data`. Sejak fase 6, yang dikirim hanya file kitab (`book.json`, `pages/`, `images/`) dan PDF, lalu kitab **baru** diimpor di VPS (`import --all --skip-existing`). Database VPS tidak pernah ditimpa. Target SSH diambil dari `.env`.
- Panel admin (fase 6a): `/admin`, dengan login satu akun (`npm run admin:password -- --write` mengisi `ADMIN_PASSWORD_HASH` di `.env`). Layar koreksi menampilkan gambar dan teks berdampingan, simpan otomatis, Ctrl+S, Ctrl+Enter (tandai dan lanjut), tombol penanda, mode gelap, dan sidebar yang bisa diperkecil. Versi teks sebelum diubah disimpan di `page_revisions`. Frontend: `admin/` (Vue + Vite + Tailwind + daisyUI), dibangun ke `dist/admin` dengan `npm run build`.
- Panel admin (fase 6b, soal-jawab): `/admin/soal-jawab`. Tabel dengan filter status (bawaan: belum ditentukan), tahun, dan kata kunci Arab; centang untuk ubah status massal; panel baca teks utuh dengan tombol pintas 1 = tabanni, 2 = bukan tabanni, 3 = belum ditentukan (lalu lanjut ke item berikutnya), J/K untuk pindah. API: `GET /admin/api/answers`, `GET /admin/api/answers/:id`, `PUT /admin/api/answers/status`.
- Panel admin (fase 6b, akses): `/admin/akses`. Buat token (nilai token, URL klien web, dan header Bearer ditampilkan sekali dengan tombol salin), ubah kuota, ganti (cabut lalu buat token baru dengan nama dan kuota yang sama), cabut (dengan konfirmasi), dan log pemakaian dengan filter pemegang dan hasil. URL memakai `PUBLIC_URL`. Angka "hari ini" tidak menghitung panggilan yang ditolak karena kuota. API: `GET/POST /admin/api/tokens`, `POST /admin/api/tokens/:id/rotate`, `POST /admin/api/tokens/:id/revoke`, `PUT /admin/api/tokens/:id/quota`, `GET /admin/api/logs`.
- Panel admin (fase 6b, kitab): `/admin/kitab` (tab Kitab dan Kategori) dan `/admin/kitab/<slug>`. Ubah judul Arab, transliterasi, penulis, deskripsi, jenis, status tabanni, dan kategori; kelola kategori (tambah, ubah, hapus); ubah data edisi dan pilih edisi aktif. Slug tidak bisa diubah. Perubahan ini hanya ada di database VPS: `import <slug> --overwrite` akan menimpanya lagi dengan isi `book.json`. API: `GET/PUT /admin/api/books/:slug`, `GET/POST /admin/api/categories`, `PUT/DELETE /admin/api/categories/:id`, `PUT /admin/api/editions/:id`, `POST /admin/api/editions/:id/activate`.
- Panel admin (fase 6b, daftar halaman): `/admin/koreksi/<slug>`. Semua halaman edisi aktif sebagai kartu (nomor cetak, nomor PDF, status, judul bab pertama di halaman itu, dan awal teksnya), dengan filter belum dikoreksi (bawaan), sudah dikoreksi, dan semua. Dibuka dari tombol "Daftar halaman" di layar Koreksi atau dari nama kitab di layar koreksi halaman. API: `GET /admin/api/books/:slug/pages`.
- Layar koreksi (2026-12-03): bagian atas hanya judul kitab (rata kanan); navigasi halaman dan status ada di bilah bawah panel gambar, progress ringkas dan tombol "Tandai koreksi" (lalu otomatis ke halaman berikutnya yang belum) dan "Batalkan tanda" di bilah bawah panel transkripsi. Tombol Simpan dihapus karena teks tersimpan otomatis (1,5 detik setelah berhenti mengetik, sebelum pindah halaman, atau Ctrl+S). Di layar lebar area kerja pas setinggi layar; di layar sempit navigasi dan tombol tanda menjadi satu bilah yang menempel di bawah.
- Pencarian soal-jawab berjalan otomatis setelah berhenti mengetik (tanpa tombol Cari).
- Kategori soal-jawab (2026-12-03): tabel `answer_categories` dan kolom `answers.source_section` (diisi otomatis dari URL saat database dibuka dan saat `import:answers`). Panel Soal-jawab: filter kategori (termasuk "belum berkategori") dan bagian sumber, "Beri kategori…"/"Lepas kategori…" untuk yang dicentang, dan chip kategori yang bisa diklik di panel baca. Tab Kategori menampilkan jumlah kitab dan soal-jawab. MCP: `search_answers` menerima `category` dan `source_section`; hasilnya dan `get_answer` menyertakan `categories` dan `source_section`; `list_categories` menyertakan `answer_count`. API: `PUT /admin/api/answers/categories` (`ids`, `add`, `remove`); `GET /admin/api/answers` menerima `category` dan `section`.
- Usulan kategori soal-jawab (2026-12-03): tabel `answer_category_suggestions`, dimuat dengan `npm run suggest:categories -- <file.json>` (kategori baru dibuat, isian admin tidak ditimpa). Di panel Soal-jawab: pilih kategori, tolak yang keliru, lalu setujui sisanya. Usulan yang ditolak tidak diusulkan lagi. API: `PUT /admin/api/answers/suggestions`.
- Kategori bertingkat (satu tingkat, `parent_id`): menyaring kategori induk ikut mencakup anaknya. Kategori bisa punya `answer_status`: soal-jawab yang masih `undetermined` otomatis mendapat status itu saat kategorinya dipasang; status yang sudah ditentukan admin tidak berubah.
- Pencarian bertahap (2026-12-03): semua kata persis → semua kata tanpa "ال" → sebagian kata (`partial_match: true`). Bila hasil kosong padahal sumber berstatus lain cocok, MCP menyebutkan jumlahnya. Log akses mencatat jumlah hasil pencarian (`result_count`), dengan filter "0 hasil".
- Tampilan HP (< 768px): bilah atas (logo, mode gelap, keluar) dan navigasi bawah 4 ikon; tabel token/log menjadi kartu; layar koreksi menampilkan satu panel dengan tombol Gambar/Teks (< 1024px). Gambar halaman bisa digeser dengan menyeret (kursor tangan), berguna saat diperbesar. Setiap layar baru dicek di lebar 375px.

## 9. Panel admin

Keputusan fase 6 (2026-12-02):
- Alamat: `/admin` di aplikasi yang sama dengan server MCP (satu proses).
- Login: satu akun admin (username + hash password di `.env` VPS), sesi cookie aman, dan pembatasan percobaan login.
- **Database VPS menjadi sumber kebenaran.** `sync:data` tidak lagi menimpa database di VPS: kitab baru dikirim sebagai file lalu diimpor di VPS, dan soal-jawab diambil langsung di VPS.
- Tahap 6a: login + koreksi halaman. Tahap 6b: kelola kitab/kategori/edisi, status tabanni soal-jawab, token dan log.

Keputusan tahap 6b (2026-12-02):
- Urutan: soal-jawab → akses & token → kitab/kategori/edisi → daftar halaman belum dikoreksi.
- Soal-jawab: tabel dengan filter (status, tahun, kata kunci Arab) dan centang untuk mengubah status beberapa item sekaligus; klik item untuk membaca teks utuh di panel samping.
- Edisi dan kitab baru tetap dikirim lewat `sync:data`. Panel hanya mengubah data edisi dan memilih edisi aktif. Bab tetap dibentuk otomatis dari judul di teks halaman (dikoreksi lewat layar koreksi).
- Tombol impor di panel ditunda; impor kitab tetap otomatis saat `sync:data`.

Keputusan 2026-12-03:
- Alamat panel tetap memakai slug kitab, bukan id: slug sama di laptop, VPS, folder, dan MCP, sedangkan id bergantung pada urutan impor.
- Nama kategori tetap bahasa Inggris (kunci filter MCP yang mudah ditebak AI); deskripsinya ditulis dalam bahasa Indonesia.
- Kategori soal-jawab memakai daftar kategori yang SAMA dengan kitab (tabel `answer_categories`, satu soal-jawab boleh beberapa kategori).
- Bagian situs sumber disimpan sebagai `source_section` (diambil otomatis dari URL, jadi fakta sumber, bukan tebakan): `political` (political-questions), `jurisprudence` (jurisprudence-questions), `ideological` (ideological-questions), `general` (ameer-cmo-site), `other` (lainnya).
- Daftar kategori (nama Inggris): political analysis, social system, economic system, da'wah method, system of government, jurisprudence (worship termasuk zakat, transactions, judiciary and punishments), usul al-fiqh, tsaqafa (hadith, qur'an, arabic, creed), thought, jihad and foreign relations, medicine and daily life.
- Soal-jawab di political analysis, social system, economic system, da'wah method, dan system of government berstatus tabanni; sisanya belum ditentukan.
- Pengisian kategori 817 soal-jawab: Claude boleh mengusulkan kategori, tetapi usulan baru berlaku setelah disetujui admin. Daftar kategori (taksonomi) tetap ditentukan admin.

- Kelola kategori, kitab (termasuk jenis dan status tabanni), edisi (termasuk memilih edisi aktif), dan bab.
- Mengisi status tabanni untuk soal-jawab, dengan daftar item yang masih `undetermined`.
- Koreksi halaman: gambar asli di satu sisi, teks yang bisa disunting di sisi lain, tombol "tandai sudah dikoreksi", dan navigasi halaman berikutnya/sebelumnya. Ada daftar halaman yang belum dikoreksi.
- Kelola akses: buat token (ditampilkan sekali), cabut, ubah kuota, lihat log pemakaian.
- Impor: jalankan impor kitab atau soal-jawab dan lihat hasilnya.
- Tampilan: Vue + Tailwind/daisyUI + ikon Lucide, dengan **tema baru** (bukan tema koor) yang dirancang memakai skill UI UX Pro Max. Antarmuka mendukung teks Arab RTL.

## 10. Teknologi
| Bagian | Pilihan |
|---|---|
| Runtime | Node 24, TypeScript |
| Server HTTP | Express 5 |
| MCP | SDK MCP resmi TypeScript, transport Streamable HTTP (VPS) dan stdio (lokal) |
| Database | better-sqlite3 + FTS5 (sqlite-vec saat fase pencarian makna) |
| Validasi | zod |
| Tes | Vitest |
| Panel admin | Vue + Tailwind + daisyUI + Lucide |
| Skrip PDF | Python 3.14 + PyMuPDF |
| Produksi | VPS milik pemilik (pm2 + Caddy), subdomain khusus (detail host di `CLAUDE.local.md`), database di `/srv/database/tabanni/`, gambar halaman di `/srv/files/tabanni/` |

Catatan Windows: npm 11 butuh `allowScripts` untuk better-sqlite3.

## 11. Repo publik
- Rahasia (`.env`, token) tidak pernah di-commit.
- Detail VPS ditulis di `CLAUDE.local.md`, yang dikecualikan dari git.
- PDF, gambar halaman, file transkripsi, dan database disimpan di folder `data/` yang **tidak di-commit**.
- Isi `data/` dikirim ke VPS lewat skrip sinkronisasi terpisah dari deploy kode:
  - database ke `/srv/database/tabanni/`;
  - **gambar halaman** (dipakai panel admin) ke `/srv/files/tabanni/images/`;
  - **PDF asli** sebagai arsip ke `/srv/files/tabanni/pdf/`. PDF ini tidak ditampilkan ke siapa pun, tapi bisa dirender ulang dengan resolusi lebih tinggi kapan saja.
- Database hanya menyimpan teks dan alamat file, bukan isi gambarnya.
- Perkiraan ukuran seluruh korpus: gambar ±1,8 GB, PDF ±60 MB. Semua ikut backup harian restic di VPS.
- Setelah panel admin berjalan, sumber kebenaran teks adalah database di VPS, karena koreksi dilakukan di sana. File transkripsi lokal hanya menjadi bahan impor awal.

## 12. Fase kerja
1. **Format dan transkripsi uji**: render `Democratya.pdf`, transkripsi 3–5 halaman, lalu kamu periksa akurasinya. Hasilnya menjadi dasar untuk menyepakati format §5.1.
2. **Kerangka proyek + database + impor 1 kitab** (lokal).
3. **MCP lokal (stdio)** dengan alat §7 untuk kitab, diuji di Claude Desktop.
4. **Soal-jawab**: pengambilan data + alat `search_answers` dan `get_answer`.
5. **MCP di VPS**: Streamable HTTP, akses token/URL, kuota, log. Diuji di Claude, ChatGPT, dan Gemini.
6. **Panel admin**: desain dengan UI UX Pro Max, lalu koreksi halaman dan kelola data dan akses.
7. **Transkripsi semua kitab** bertahap, sambil koreksi.
8. **Pencarian makna** (embedding, dengan opsi dan biaya diajukan saat itu).
9. **Kerangka berpikir** per bidang.

## 13. Kriteria berhasil versi 1
- Penguji bisa menyambungkan tabanni di Claude, ChatGPT, dan Gemini, lalu mendapat jawaban yang mengutip kitab dengan halaman cetak yang benar.
- `get_page` mengembalikan teks yang sama dengan gambar aslinya untuk halaman yang sudah dikoreksi.
- Token yang dicabut langsung ditolak, dan kuota berjalan.
- Semua halaman Democratya sudah berstatus `reviewed`.

## 14. Biaya
- Anggaran awal Rp500.000.
- Transkripsi memakai langganan Claude yang sudah ada (Rp0 tambahan).
- VPS sudah berjalan (Rp0 tambahan). Domain memakai subdomain dari domain milik pemilik.
- Biaya bulanan MCP sekitar Rp0. Biaya embedding baru muncul di fase 8.

## 15. Risiko
| Risiko | Penangkal |
|---|---|
| Kesalahan transkripsi AI (harakat ayat, huruf mirip) | status koreksi, pemeriksaan semua halaman oleh admin |
| Transkripsi manual lewat sesi berjalan lambat untuk ribuan halaman | dikerjakan bertahap per kitab; metode lain bisa dipertimbangkan nanti |
| URL rahasia bocor | cabut token, kuota, log |
| Pengunduhan seluruh kitab lewat `get_page` | kuota harian, log |
| RAM VPS terbatas (sekitar 1,3 GB bebas) | tidak ada model AI di VPS; embedding lewat API |
| Klien tidak mematuhi instruksi pelabelan jawaban | diterima di v1; aplikasi sendiri nanti bisa memaksanya |
| Izin untuk model langganan belum jelas | data tidak di-commit; langganan di luar v1 |
