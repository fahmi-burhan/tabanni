/**
 * Mengirim data lokal ke VPS (PRD §11): database konten, gambar halaman, dan PDF asli.
 * Token dan log (access.db) di VPS tidak disentuh.
 *
 * Pemakaian: npm run sync:data -- [--no-files] [--no-reload]
 * Env (di .env, tidak di-commit):
 *   TABANNI_SSH_TARGET        wajib, mis. user@host
 *   TABANNI_REMOTE_DB_DIR     bawaan /srv/database/tabanni
 *   TABANNI_REMOTE_FILES_DIR  bawaan /srv/files/tabanni
 *   TABANNI_PM2_APP           bawaan tabanni
 */
import { spawn } from "node:child_process";
import { existsSync, readdirSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import Database from "better-sqlite3";
import { databasePath } from "../db/connection.ts";

const { values } = parseArgs({
  options: {
    "no-files": { type: "boolean", default: false },
    "no-reload": { type: "boolean", default: false },
  },
});

const target = process.env.TABANNI_SSH_TARGET;
if (!target) {
  console.error("TABANNI_SSH_TARGET belum diisi di .env (mis. user@host).");
  process.exit(1);
}
const remoteDbDir = process.env.TABANNI_REMOTE_DB_DIR ?? "/srv/database/tabanni";
const remoteFilesDir = process.env.TABANNI_REMOTE_FILES_DIR ?? "/srv/files/tabanni";
const pm2App = process.env.TABANNI_PM2_APP ?? "tabanni";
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

const sizeMb = (path: string) => (statSync(path).size / 1024 / 1024).toFixed(1);

// 1. Salinan database yang konsisten (tanpa file WAL), mode jurnal biasa supaya aman dibuka hanya-baca.
const snapshot = join(tmpdir(), `tabanni-sync-${Date.now()}.db`);
const source = new Database(databasePath(), { readonly: true });
source.exec(`VACUUM INTO '${snapshot.replaceAll("'", "''")}'`);
source.close();
const snap = new Database(snapshot);
snap.pragma("journal_mode = DELETE");
snap.close();
console.log(`Database: salinan ${sizeMb(snapshot)} MB`);

try {
  await run("ssh", [target, `mkdir -p ${remoteDbDir} ${remoteFilesDir}`]);
  await run("scp", ["-q", snapshot, `${target}:${remoteDbDir}/tabanni.db.new`]);
  await run("ssh", [target, `mv -f ${remoteDbDir}/tabanni.db.new ${remoteDbDir}/tabanni.db`]);
  console.log(`Database terkirim ke ${remoteDbDir}/tabanni.db`);

  // 2. Gambar halaman dan PDF asli, dikirim sebagai arsip tar lewat ssh.
  if (!values["no-files"]) {
    const entries = existsSync(join(dataDir, "books"))
      ? readdirSync(join(dataDir, "books"))
          .map((slug) => `books/${slug}/images`)
          .filter((p) => existsSync(join(dataDir, p)))
      : [];
    if (existsSync(join(dataDir, "pdf"))) entries.push("pdf");
    if (entries.length > 0) {
      const tar = spawn("tar", ["-cf", "-", "-C", dataDir, ...entries], { stdio: ["ignore", "pipe", "inherit"] });
      await run("ssh", [target, `tar -xf - -C ${remoteFilesDir}`], tar);
      console.log(`File terkirim ke ${remoteFilesDir}: ${entries.join(", ")}`);
    }
  }

  // 3. Muat ulang server supaya membuka database yang baru.
  if (!values["no-reload"]) {
    await run("ssh", [target, `bash -lc 'pm2 reload ${pm2App} --update-env >/dev/null && echo "pm2: ${pm2App} dimuat ulang"'`]);
  }
} finally {
  rmSync(snapshot, { force: true });
}
