/**
 * Normalisasi teks Arab untuk pencarian (PRD §5.2).
 * Teks tampilan tetap asli; hasil fungsi ini hanya untuk indeks dan kueri.
 */

// Harakat, tanwin, syadah, sukun, dagger alif, tanda-tanda mushaf, dan kashida.
const ARABIC_MARKS = /[ؐ-ًؚ-ٰٟۖ-ۜ۟-۪ۨ-ۭـ]/g;

const UNIFY: ReadonlyArray<[RegExp, string]> = [
  [/[أإآٱٲٳ]/g, "ا"],
  [/ى/g, "ي"],
  [/ة/g, "ه"],
];

const ARABIC_DIGITS = /[٠-٩۰-۹]/g;

function toLatinDigit(char: string): string {
  const code = char.charCodeAt(0);
  const base = code >= 0x06f0 ? 0x06f0 : 0x0660;
  return String(code - base);
}

export function normalize(text: string): string {
  // NFKC mengurai ligatur seperti ﷺ dan ﷲ menjadi huruf biasa.
  let result = text.normalize("NFKC").replace(ARABIC_MARKS, "");
  for (const [pattern, replacement] of UNIFY) {
    result = result.replace(pattern, replacement);
  }
  return result.replace(ARABIC_DIGITS, toLatinDigit).replace(/\s+/g, " ").trim();
}
