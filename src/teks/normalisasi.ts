/**
 * Normalisasi teks Arab untuk pencarian (PRD §5.2).
 * Teks tampilan tetap asli; hasil fungsi ini hanya untuk indeks dan kueri.
 */

// Harakat, tanwin, syadah, sukun, dagger alif, tanda-tanda mushaf, dan kashida.
const TANDA_BACA_ARAB = /[ؐ-ًؚ-ٰٟۖ-ۜ۟-۪ۨ-ۭـ]/g;

const SERAGAMKAN: ReadonlyArray<[RegExp, string]> = [
  [/[أإآٱٲٳ]/g, "ا"],
  [/ى/g, "ي"],
  [/ة/g, "ه"],
];

const ANGKA_ARAB = /[٠-٩۰-۹]/g;

function keAngkaLatin(huruf: string): string {
  const kode = huruf.charCodeAt(0);
  const dasar = kode >= 0x06f0 ? 0x06f0 : 0x0660;
  return String(kode - dasar);
}

export function normalisasi(teks: string): string {
  // NFKC mengurai ligatur seperti ﷺ dan ﷲ menjadi huruf biasa.
  let hasil = teks.normalize("NFKC").replace(TANDA_BACA_ARAB, "");
  for (const [pola, ganti] of SERAGAMKAN) {
    hasil = hasil.replace(pola, ganti);
  }
  return hasil.replace(ANGKA_ARAB, keAngkaLatin).replace(/\s+/g, " ").trim();
}
