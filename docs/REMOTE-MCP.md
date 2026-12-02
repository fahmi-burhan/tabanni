# Memakai MCP tabanni jarak jauh

Setiap penguji mendapat **token pribadi** dari admin. URL MCP-nya:

```
https://<domain>/mcp/<token>
```

Jangan bagikan URL ini; siapa pun yang memegangnya bisa memakai kuota pemiliknya. Kalau bocor, minta admin mencabutnya.

## Claude (claude.ai / Claude Desktop)
1. **Settings → Connectors → Add custom connector**.
2. Isi nama `tabanni` dan URL di atas. Bagian OAuth dikosongkan.
3. Di percakapan, aktifkan konektor `tabanni` dari menu alat.

## ChatGPT
1. **Settings → Apps & Connectors → Advanced settings**, lalu aktifkan **Developer mode**.
2. **Create connector**: isi nama `tabanni` dan URL di atas, lalu pilih **No authentication**.
3. Di percakapan, pilih konektor `tabanni`.

## Gemini
- **Gemini app**: tambahkan aplikasi terhubung kustom dengan URL di atas, kalau fiturnya tersedia di akunmu.
- **Gemini CLI** (`~/.gemini/settings.json`):

```json
{
  "mcpServers": {
    "tabanni": {
      "httpUrl": "https://<domain>/mcp",
      "headers": { "Authorization": "Bearer <token>" }
    }
  }
}
```

## Aplikasi pihak ketiga
Pakai transport Streamable HTTP ke `https://<domain>/mcp` dengan header `Authorization: Bearer <token>`.

## Batas
- Kuota bawaan 300 panggilan alat per hari (UTC) per token, dan bisa diubah admin.
- Kalau kuota habis, alat mengembalikan pesan "Kuota harian … sudah habis".

## Untuk admin (di VPS, folder aplikasi)
```
npm run token -- create "Nama Penguji" [--quota 300]
npm run token -- list
npm run token -- revoke <id>
npm run token -- quota <id> <jumlah>
```
