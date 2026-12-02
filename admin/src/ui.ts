/** Gaya kecil yang dipakai beberapa layar. */
import type { TabanniStatus } from "./api";

/** Warna chip status tabanni: tabanni = biru, belum ditentukan = merah muda (perlu perhatian), bukan = netral. */
export const statusChipStyle = (s: TabanniStatus | string) =>
  s === "tabanni"
    ? "background: var(--ok-bg); color: var(--ok-text)"
    : s === "undetermined"
      ? "background: var(--chip-bg); color: var(--chip-text)"
      : "background: var(--color-base-300); color: var(--muted)";
