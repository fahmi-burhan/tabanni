/**
 * Membuat hash password admin untuk ADMIN_PASSWORD_HASH di .env.
 * Password diketik saat diminta (tidak ditampilkan di layar) dan tidak disimpan di mana pun.
 * Pemakaian:
 *   npm run admin:password              (menampilkan baris untuk .env)
 *   npm run admin:password -- --write   (langsung menulis/mengganti baris itu di .env aplikasi)
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { hashPassword } from "../admin/auth.ts";

const write = process.argv.includes("--write");

function ask(prompt: string): Promise<string> {
  return new Promise((resolveAnswer) => {
    const stdin = process.stdin;
    process.stdout.write(prompt);
    let value = "";
    const raw = stdin.isTTY;
    if (raw) stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding("utf8");
    const onData = (chunk: string) => {
      for (const ch of chunk) {
        if (ch === "\r" || ch === "\n") {
          stdin.off("data", onData);
          if (raw) stdin.setRawMode(false);
          stdin.pause();
          process.stdout.write("\n");
          resolveAnswer(value);
          return;
        }
        if (ch === "\u0003") process.exit(130);
        if (ch === "\u007f" || ch === "\b") value = value.slice(0, -1);
        else value += ch;
      }
    };
    stdin.on("data", onData);
  });
}

const first = await ask("Password admin baru: ");
if (first.length < 12) {
  console.error("Password minimal 12 karakter.");
  process.exit(1);
}
const second = await ask("Ulangi password: ");
if (first !== second) {
  console.error("Password tidak sama.");
  process.exit(1);
}
const line = `ADMIN_PASSWORD_HASH=${hashPassword(first)}`;
if (write) {
  const envPath = resolve(import.meta.dirname, "..", "..", ".env");
  const lines = existsSync(envPath) ? readFileSync(envPath, "utf8").split(/\r?\n/).filter((l) => l !== "") : [];
  const kept = lines.filter((l) => !l.startsWith("ADMIN_PASSWORD_HASH="));
  if (!kept.some((l) => l.startsWith("ADMIN_USERNAME="))) kept.push("ADMIN_USERNAME=admin");
  writeFileSync(envPath, [...kept, line].join("\n") + "\n", { mode: 0o600 });
  console.log(`\nHash password disimpan di ${envPath}. Muat ulang server supaya berlaku.`);
} else {
  console.log("\nTambahkan baris ini ke .env, lalu muat ulang server:\n");
  console.log(line);
}
