import { z } from "zod";

export const BOOK_TYPES = ["kitab", "nashrah"] as const;
export const TABANNI_STATUSES = ["tabanni", "not_tabanni", "undetermined"] as const;

export type BookType = (typeof BOOK_TYPES)[number];
export type TabanniStatus = (typeof TABANNI_STATUSES)[number];

/** Isi file data/books/<slug>/book.json. */
export const BookMetadata = z.object({
  slug: z.string().regex(/^[a-z0-9-]+$/, "slug hanya huruf kecil, angka, dan tanda -"),
  type: z.enum(BOOK_TYPES),
  tabanni_status: z.enum(TABANNI_STATUSES).default("undetermined"),
  title: z.string().min(1),
  alt_title: z.string().optional(),
  author: z.string().optional(),
  description: z.string().default(""),
  categories: z.array(z.object({ name: z.string().min(1), description: z.string().optional() })).default([]),
  edition: z.object({
    name: z.string().min(1),
    publisher: z.string().optional(),
    year: z.string().optional(),
    pdf_file: z.string().optional(),
    is_active: z.boolean().default(true),
  }),
});

export type BookMetadata = z.infer<typeof BookMetadata>;
