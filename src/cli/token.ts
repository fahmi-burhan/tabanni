/**
 * Kelola token akses MCP jarak jauh.
 *   npm run token -- create "Nama Penguji" [--quota 300]
 *   npm run token -- list
 *   npm run token -- revoke <id>
 *   npm run token -- quota <id> <jumlah>
 * Env PUBLIC_URL (mis. https://contoh.domain) dipakai untuk menampilkan URL MCP lengkap.
 */
import { parseArgs } from "node:util";
import { createToken, DEFAULT_DAILY_QUOTA, listTokens, openAccessDatabase, revokeToken, setQuota } from "../access/access.ts";

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { quota: { type: "string" } },
});
const [command, ...rest] = positionals;
const usage = () => {
  console.error('Pemakaian: npm run token -- create "Nama" [--quota 300] | list | revoke <id> | quota <id> <jumlah>');
  process.exit(1);
};

const db = openAccessDatabase();
try {
  if (command === "create" && rest[0]) {
    const quota = values.quota ? Number(values.quota) : DEFAULT_DAILY_QUOTA;
    const { id, token } = createToken(db, rest[0], quota);
    const base = (process.env.PUBLIC_URL ?? "https://<domain>").replace(/\/$/, "");
    console.log(`Token #${id} untuk "${rest[0]}" (kuota ${quota}/hari). Simpan sekarang, token tidak bisa ditampilkan lagi.\n`);
    console.log(`Klien web (Claude/ChatGPT/Gemini, pilih "tanpa autentikasi"):\n  ${base}/mcp/${token}\n`);
    console.log(`Aplikasi/CLI:\n  URL: ${base}/mcp\n  Header: Authorization: Bearer ${token}`);
  } else if (command === "list") {
    console.table(
      listTokens(db).map((t) => ({
        id: t.id,
        nama: t.name,
        aktif: t.is_active === 1 ? "ya" : `dicabut ${t.revoked_at}`,
        kuota: t.daily_quota,
        hari_ini: t.calls_today,
        total: t.calls_total,
        terakhir: t.last_used_at ?? "-",
      })),
    );
  } else if (command === "revoke" && rest[0]) {
    console.log(revokeToken(db, Number(rest[0])) ? `Token #${rest[0]} dicabut.` : `Token #${rest[0]} tidak ditemukan atau sudah dicabut.`);
  } else if (command === "quota" && rest[0] && rest[1]) {
    console.log(setQuota(db, Number(rest[0]), Number(rest[1])) ? `Kuota token #${rest[0]} menjadi ${rest[1]}/hari.` : `Token #${rest[0]} tidak ditemukan.`);
  } else {
    usage();
  }
} finally {
  db.close();
}
