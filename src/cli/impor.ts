import { join } from "node:path";
import { parseArgs } from "node:util";
import { bukaDatabase, pathDatabase } from "../db/koneksi.ts";
import { imporKitab } from "../impor/impor-kitab.ts";

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { timpa: { type: "boolean", default: false } },
});

const slug = positionals[0];
if (!slug) {
  console.error("Pemakaian: npm run impor -- <slug> [--timpa]");
  process.exit(1);
}

const db = bukaDatabase();
try {
  const hasil = imporKitab(db, join("data", "kitab", slug), { timpa: values.timpa });
  console.log(
    `${hasil.slug}: ${hasil.jumlahHalaman} halaman, ${hasil.jumlahBab} bab, ` +
      `${hasil.belumDikoreksi} belum dikoreksi -> ${pathDatabase()}`,
  );
} catch (err) {
  console.error((err as Error).message);
  process.exitCode = 1;
} finally {
  db.close();
}
