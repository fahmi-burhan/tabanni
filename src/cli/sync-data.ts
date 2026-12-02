/**
 * Mengirim kitab dari laptop ke VPS (PRD §9 dan §11).
 * Database di VPS adalah sumber kebenaran (koreksi dari panel admin), jadi TIDAK ditimpa.
 * Yang dikirim: data/books/<slug>/{book.json,pages,images} dan data/pdf, hanya file yang belum ada
 * atau ukurannya berbeda di VPS, dalam paket kecil (koneksi yang putus cukup mengulang satu paket).
 * Setelah itu kitab BARU diimpor di VPS (`import --all --skip-existing`); kitab yang sudah ada tidak berubah.
 *
 * Pemakaian: npm run sync:data -- [--no-import]
 * Env (di .env, tidak di-commit):
 *   TABANNI_SSH_TARGET        wajib, mis. user@host
 *   TABANNI_REMOTE_FILES_DIR  bawaan /srv/files/tabanni
 *   TABANNI_REMOTE_APP_DIR    bawaan ~/sites/tabanni
 */
import { execFileSync, spawn } from "node:child_process";
import { existsSync, readdirSync, statSync } from "node:fs";
import { join, relative, resolve, sep } from "node:path";
import { parseArgs } from "node:util";

const { values } = parseArgs({ options: { "no-import": { type: "boolean", default: false } } });

const target = process.env.TABANNI_SSH_TARGET ?? "";
if (!target) {
  console.error("TABANNI_SSH_TARGET belum diisi di .env (mis. user@host).");
  process.exit(1);
}
const remoteFilesDir = process.env.TABANNI_REMOTE_FILES_DIR ?? "/srv/files/tabanni";
const remoteAppDir = process.env.TABANNI_REMOTE_APP_DIR ?? "~/sites/tabanni";
const dataDir = resolve(import.meta.dirname, "..", "..", "data");
const BATCH_BYTES = 1024 * 1024;

/** Menjalankan perintah; bila `input` diberikan, stdout perintah itu dialirkan ke stdin perintah ini. */
function run(cmd: string, args: string[], input?: ReturnType<typeof spawn>): Promise<void> {
  return new Promise((ok, fail) => {
    const child = spawn(cmd, args, { stdio: [input ? "pipe" : "inherit", "inherit", "inherit"] });
    if (input?.stdout && child.stdin) input.stdout.pipe(child.stdin);
    child.stdin?.on("error", () => {}); // EPIPE saat ssh putus: kegagalan dilaporkan lewat kode keluar
    child.on("error", fail);
    child.on("exit", (code) => (code === 0 ? ok() : fail(new Error(`${cmd} keluar dengan kode ${code}`))));
  });
}

/** Semua file di bawah `dir`, sebagai path relatif dengan pemisah "/". */
function walk(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) out.push(...walk(full));
    else out.push(relative(dataDir, full).split(sep).join("/"));
  }
  return out;
}

const local: string[] = [];
if (existsSync(join(dataDir, "books"))) {
  for (const slug of readdirSync(join(dataDir, "books"))) {
    const bookDir = join(dataDir, "books", slug);
    if (existsSync(join(bookDir, "book.json"))) local.push(`books/${slug}/book.json`);
    for (const part of ["pages", "images"]) if (existsSync(join(bookDir, part))) local.push(...walk(join(bookDir, part)));
  }
}
if (existsSync(join(dataDir, "pdf"))) local.push(...walk(join(dataDir, "pdf")));

// Ukuran file yang sudah ada di VPS.
const listing = execFileSync(
  "ssh",
  [target, `mkdir -p ${remoteFilesDir} && cd ${remoteFilesDir} && find . -type f -printf '%P\\t%s\\n'`],
  { encoding: "utf8" },
);
const remoteSizes = new Map(
  listing
    .split("\n")
    .filter(Boolean)
    .map((line) => {
      const [path, size] = line.split("\t");
      return [path ?? "", Number(size)] as const;
    }),
);

const pending = local.filter((p) => remoteSizes.get(p) !== statSync(join(dataDir, p)).size);
console.log(`${local.length} file lokal, ${pending.length} perlu dikirim.`);

const batches: string[][] = [];
let current: string[] = [];
let currentBytes = 0;
for (const p of pending) {
  const size = statSync(join(dataDir, p)).size;
  if (current.length > 0 && currentBytes + size > BATCH_BYTES) {
    batches.push(current);
    current = [];
    currentBytes = 0;
  }
  current.push(p);
  currentBytes += size;
}
if (current.length > 0) batches.push(current);

for (const [i, batch] of batches.entries()) {
  for (let attempt = 1; ; attempt++) {
    try {
      const tar = spawn("tar", ["-cf", "-", "-C", dataDir, ...batch], { stdio: ["ignore", "pipe", "inherit"] });
      tar.stdout?.on("error", () => {});
      await run("ssh", [target, `tar -xf - -C ${remoteFilesDir}`], tar);
      console.log(`Paket ${i + 1}/${batches.length} terkirim (${batch.length} file).`);
      break;
    } catch (err) {
      if (attempt >= 3) throw new Error(`Paket ${i + 1} gagal setelah 3 percobaan: ${(err as Error).message}`);
      console.log(`Koneksi putus di paket ${i + 1}, mencoba lagi (${attempt + 1}/3)…`);
    }
  }
}

if (!values["no-import"]) {
  await run("ssh", [
    target,
    `bash -lc 'cd ${remoteAppDir} && node --env-file=.env src/cli/import.ts --all --skip-existing'`,
  ]);
}
