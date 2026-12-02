/**
 * Mengirim kitab dari laptop ke VPS (PRD §9 dan §11).
 * Database di VPS adalah sumber kebenaran (koreksi dari panel admin), jadi TIDAK ditimpa.
 * Yang dikirim: data/books/<slug>/{book.json,pages,images} dan data/pdf. Setelah itu kitab
 * BARU diimpor di VPS (`import --all --skip-existing`); kitab yang sudah ada tidak berubah.
 *
 * Pemakaian: npm run sync:data -- [--no-import]
 * Env (di .env, tidak di-commit):
 *   TABANNI_SSH_TARGET        wajib, mis. user@host
 *   TABANNI_REMOTE_FILES_DIR  bawaan /srv/files/tabanni
 *   TABANNI_REMOTE_APP_DIR    bawaan ~/sites/tabanni
 */
import { spawn } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";

const { values } = parseArgs({ options: { "no-import": { type: "boolean", default: false } } });

const target = process.env.TABANNI_SSH_TARGET;
if (!target) {
  console.error("TABANNI_SSH_TARGET belum diisi di .env (mis. user@host).");
  process.exit(1);
}
const remoteFilesDir = process.env.TABANNI_REMOTE_FILES_DIR ?? "/srv/files/tabanni";
const remoteAppDir = process.env.TABANNI_REMOTE_APP_DIR ?? "~/sites/tabanni";
const dataDir = resolve(import.meta.dirname, "..", "..", "data");

/** Menjalankan perintah; bila `input` diberikan, stdout perintah itu dialirkan ke stdin perintah ini. */
function run(cmd: string, args: string[], input?: ReturnType<typeof spawn>): Promise<void> {
  return new Promise((ok, fail) => {
    const child = spawn(cmd, args, { stdio: [input ? "pipe" : "inherit", "inherit", "inherit"] });
    if (input?.stdout && child.stdin) input.stdout.pipe(child.stdin);
    child.on("error", fail);
    child.on("exit", (code) => (code === 0 ? ok() : fail(new Error(`${cmd} keluar dengan kode ${code}`))));
  });
}

const entries: string[] = [];
if (existsSync(join(dataDir, "books"))) {
  for (const slug of readdirSync(join(dataDir, "books"))) {
    for (const part of ["book.json", "pages", "images"]) {
      if (existsSync(join(dataDir, "books", slug, part))) entries.push(`books/${slug}/${part}`);
    }
  }
}
if (existsSync(join(dataDir, "pdf"))) entries.push("pdf");
if (entries.length === 0) {
  console.error("Tidak ada data untuk dikirim.");
  process.exit(1);
}

await run("ssh", [target, `mkdir -p ${remoteFilesDir}`]);
const tar = spawn("tar", ["-cf", "-", "-C", dataDir, ...entries], { stdio: ["ignore", "pipe", "inherit"] });
await run("ssh", [target, `tar -xf - -C ${remoteFilesDir}`], tar);
console.log(`File terkirim ke ${remoteFilesDir} (${entries.length} bagian).`);

if (!values["no-import"]) {
  await run("ssh", [
    target,
    `bash -lc 'cd ${remoteAppDir} && node --env-file=.env src/cli/import.ts --all --skip-existing'`,
  ]);
}
