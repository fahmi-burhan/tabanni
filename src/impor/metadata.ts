import { z } from "zod";

/** Isi file data/kitab/<slug>/kitab.json. */
export const MetadataKitab = z.object({
  slug: z.string().regex(/^[a-z0-9-]+$/, "slug hanya huruf kecil, angka, dan tanda -"),
  jenis: z.enum(["buku", "nasyrah"]),
  status_tabanni: z.enum(["tabanni", "bukan_tabanni", "belum_ditentukan"]).default("belum_ditentukan"),
  judul: z.string().min(1),
  judul_alternatif: z.string().optional(),
  penulis: z.string().optional(),
  deskripsi: z.string().default(""),
  kategori: z.array(z.object({ nama: z.string().min(1), deskripsi: z.string().optional() })).default([]),
  edisi: z.object({
    nama: z.string().min(1),
    penerbit: z.string().optional(),
    tahun: z.string().optional(),
    file_pdf: z.string().optional(),
    aktif: z.boolean().default(true),
  }),
});

export type MetadataKitab = z.infer<typeof MetadataKitab>;
