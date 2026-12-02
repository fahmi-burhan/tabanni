# Menjalankan MCP tabanni secara lokal (stdio)

## Prasyarat
- Node 24 atau lebih baru. Semua perintah dijalankan langsung dengan `node`, karena Node 24 bisa menjalankan TypeScript tanpa langkah build.
- Database sudah terisi: `npm run import -- <slug>` (lokasi bawaan `data/tabanni.db`).

## Uji cepat dari terminal
```
npm run test:mcp
```
Perintah ini menjalankan server lewat stdio, lalu memanggil `list_books`, `search`, `find_verse`, dan `get_page`.

## Menyambungkan ke Claude Desktop
1. Buka Claude Desktop, lalu **Settings → Developer → Edit Config**.
2. Tambahkan entri `tabanni` ke `mcpServers`. Ganti path sesuai lokasi repo di komputermu:

```json
{
  "mcpServers": {
    "tabanni": {
      "command": "C:\\Program Files\\nodejs\\node.exe",
      "args": ["D:\\path\\ke\\tabanni\\src\\mcp\\stdio.ts"]
    }
  }
}
```

3. Tutup Claude Desktop sepenuhnya (termasuk dari system tray), lalu buka lagi.
4. Di percakapan baru, pastikan alat `tabanni` muncul di menu alat.

Server membuka database dalam mode **hanya-baca**. Untuk memakai database lain, tambahkan `"env": { "TABANNI_DB": "D:\\...\\lain.db" }`.

## Contoh pertanyaan uji
- "Apa saja kitab yang ada di tabanni?"
- "Menurut kitab, apa hubungan demokrasi dengan akidah pemisahan agama dari kehidupan?"
- "Apakah demokrasi sama dengan syura? Sertakan kutipan dan halamannya."
- "Di halaman mana ayat فلا وربك لا يؤمنون dikutip?"

Jawaban yang diharapkan:
- dibagi menjadi bagian "Dari kitab" (kutipan Arab + terjemahan + halaman cetak) dan "Analisis AI";
- memberi catatan untuk halaman yang `unreviewed`.

## Alat yang tersedia
| Alat | Kegunaan |
|---|---|
| `list_categories` | kategori dan jumlah kitab |
| `list_books` | kitab beserta slug, jenis, status tabanni, dan jumlah halaman |
| `get_table_of_contents` | bab dan halaman cetaknya |
| `search` | cari kata kunci bahasa Arab (tanpa harakat, kata berimbuhan ikut cocok) |
| `get_page` | teks asli satu halaman, memakai nomor cetak atau `pdf:<n>` |
| `find_verse` | tempat sebuah ayat dikutip, dicari dari potongan lafaz |
| `search_answers` | cari kata kunci bahasa Arab di arsip soal-jawab (bisa disaring per tahun) |
| `get_answer` | teks utuh satu soal-jawab beserta tanggal dan `source_url` |

Arti nilai di data:
- `type`: `kitab` atau `nashrah`.
- `tabanni_status`: `tabanni`, `not_tabanni` (bukan tabanni), atau `undetermined` (belum ditentukan).
- `review_status`: `reviewed` = sudah dikoreksi, `unreviewed` = belum dikoreksi.

Batasan saat ini:
- `find_verse` belum bisa mencari dengan nama surah atau nomor ayat.
- Ayat yang terpotong di pergantian halaman bisa terlewat oleh `find_verse`.
