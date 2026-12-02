/**
 * Uji asap server MCP lewat stdio, persis seperti klien sungguhan menjalankannya.
 * Pemakaian: npm run uji:mcp
 */
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";

const server = fileURLToPath(new URL("../mcp/stdio.ts", import.meta.url));
const client = new Client({ name: "uji-mcp", version: "1.0.0" });
await client.connect(new StdioClientTransport({ command: process.execPath, args: [server] }));

const { tools } = await client.listTools();
console.log("Alat:", tools.map((t) => t.name).join(", "));

const teks = async (name: string, args: Record<string, unknown>) => {
  const r = await client.callTool({ name, arguments: args });
  return (r.content as Array<{ text: string }>)[0]?.text ?? "";
};

console.log("\n# daftar_kitab\n" + (await teks("daftar_kitab", {})));
console.log("\n# cari الشورى (2 hasil)\n" + (await teks("cari", { kata_kunci: "الشورى", batas: 2 })));
console.log("\n# cari_ayat\n" + (await teks("cari_ayat", { potongan_ayat: "فلا وربك لا يؤمنون" })));
const halaman = JSON.parse(await teks("buka_halaman", { kitab: "democratya", halaman: "11" }));
console.log(`\n# buka_halaman 11: ${halaman.teks.length} karakter, status ${halaman.statusKoreksi}`);

await client.close();
