# Menjalankan MCP tabanni secara lokal (stdio)

## Prasyarat
- Node 24 atau lebih baru. Server dijalankan langsung dengan `node`, karena Node 24 bisa menjalankan TypeScript tanpa langkah build.
- Database sudah terisi: `npm run impor -- <slug>` (lokasi bawaan `data/tabanni.db`).

## Uji cepat dari terminal
```
npm run uji:mcp
```
Perintah ini menjalankan server lewat stdio, lalu memanggil `daftar_kitab`, `cari`, `cari_ayat`, dan `buka_halaman`.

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
- memberi catatan untuk halaman yang `belum_dikoreksi`.

## Alat yang tersedia
| Alat | Kegunaan |
|---|---|
| `daftar_kategori` | kategori dan jumlah kitab |
| `daftar_kitab` | kitab beserta slug, jenis, status tabanni, dan jumlah halaman |
| `daftar_isi` | bab dan halaman cetaknya |
| `cari` | cari kata kunci bahasa Arab (tanpa harakat, kata berimbuhan ikut cocok) |
| `buka_halaman` | teks asli satu halaman, memakai nomor cetak atau `pdf:<n>` |
| `cari_ayat` | tempat sebuah ayat dikutip, dicari dari potongan lafaz |

Batasan saat ini:
- `cari_ayat` belum bisa mencari dengan nama surah atau nomor ayat.
- Ayat yang terpotong di pergantian halaman bisa terlewat oleh `cari_ayat`.
