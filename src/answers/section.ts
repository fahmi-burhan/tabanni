/** Bagian situs sumber tempat soal-jawab dimuat (PRD §9), diambil dari URL-nya. */
export const SOURCE_SECTIONS = ["political", "jurisprudence", "ideological", "general", "other"] as const;
export type SourceSection = (typeof SOURCE_SECTIONS)[number];

export function sourceSection(url: string): SourceSection {
  if (url.includes("/political-questions/")) return "political";
  if (url.includes("/jurisprudence-questions/")) return "jurisprudence";
  if (url.includes("/ideological-questions/")) return "ideological";
  if (url.includes("/ameer-cmo-site/")) return "general";
  return "other";
}
