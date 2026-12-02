/**
 * Uji asap server MCP lewat stdio, persis seperti klien sungguhan menjalankannya.
 * Pemakaian: npm run test:mcp
 */
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";

const server = fileURLToPath(new URL("../mcp/stdio.ts", import.meta.url));
const client = new Client({ name: "test-mcp", version: "1.0.0" });
await client.connect(new StdioClientTransport({ command: process.execPath, args: [server] }));

const { tools } = await client.listTools();
console.log("Alat:", tools.map((t) => t.name).join(", "));

const text = async (name: string, args: Record<string, unknown>) => {
  const r = await client.callTool({ name, arguments: args });
  return (r.content as Array<{ text: string }>)[0]?.text ?? "";
};

const booksJson = await text("list_books", {});
console.log("\n# list_books\n" + booksJson);
const firstBook = (JSON.parse(booksJson) as Array<{ book: string }>)[0]?.book ?? "";
console.log("\n# search الشورى (2 hasil)\n" + (await text("search", { query: "الشورى", limit: 2 })));
console.log("\n# find_verse\n" + (await text("find_verse", { verse_text: "فلا وربك لا يؤمنون" })));
const page = JSON.parse(await text("get_page", { book: firstBook, page: "11" }));
console.log(`\n# get_page ${firstBook} hal. 11: ${page.text?.length ?? 0} karakter, status ${page.review_status}`);

await client.close();
