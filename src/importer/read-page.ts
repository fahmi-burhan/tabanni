import { parse as parseYaml } from "yaml";
import { z } from "zod";

const PageFrontmatter = z.object({
  pdf_page: z.number().int().positive(),
  printed_page: z.union([z.number().int(), z.string().min(1), z.null()]),
  review_status: z.enum(["unreviewed", "reviewed"]),
  method: z.string().optional(),
});

export type ReviewStatus = z.infer<typeof PageFrontmatter>["review_status"];

export interface Heading {
  level: number;
  title: string;
}

export interface PageFile {
  pdfPage: number;
  printedPage: string | null;
  reviewStatus: ReviewStatus;
  method: string | null;
  text: string;
  headings: Heading[];
}

const FRONTMATTER = /^﻿?---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/;
const HEADING = /^(#{1,6})\s+(.+?)\s*$/;

/** Membaca satu file transkripsi halaman (format PRD §5.1). */
export function readPageFile(content: string, fileName: string): PageFile {
  const match = FRONTMATTER.exec(content);
  if (!match) throw new Error(`${fileName}: bagian atas (---) tidak ditemukan`);

  const parsed = PageFrontmatter.safeParse(parseYaml(match[1] ?? ""));
  if (!parsed.success) {
    throw new Error(`${fileName}: bagian atas tidak valid: ${z.prettifyError(parsed.error)}`);
  }
  const meta = parsed.data;
  const text = (match[2] ?? "").replace(/\r\n/g, "\n").trim();

  const headings: Heading[] = [];
  for (const line of text.split("\n")) {
    const h = HEADING.exec(line);
    if (h) headings.push({ level: (h[1] ?? "#").length, title: (h[2] ?? "").trim() });
  }

  return {
    pdfPage: meta.pdf_page,
    printedPage: meta.printed_page === null ? null : String(meta.printed_page),
    reviewStatus: meta.review_status,
    method: meta.method ?? null,
    text,
    headings,
  };
}

/** Teks tanpa penanda markdown, sebagai bahan normalisasi pencarian. */
export function plainText(text: string): string {
  return text.replace(/^#{1,6}\s+/gm, "").replace(/\*\*/g, "");
}
