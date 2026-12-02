"""Render setiap halaman PDF menjadi PNG abu-abu.

Pemakaian:
    python scripts/render_pdf.py data/pdf/democratya.pdf democratya
    python scripts/render_pdf.py data/pdf/democratya.pdf democratya --dpi 200 --out data/kitab

Hasil: <out>/<slug>/gambar/0001.png, 0002.png, ... (nomor = urutan halaman PDF).
"""

import argparse
import sys
from pathlib import Path

import pymupdf


def main() -> int:
    parser = argparse.ArgumentParser(description="Render halaman PDF menjadi PNG abu-abu.")
    parser.add_argument("pdf", type=Path, help="path file PDF")
    parser.add_argument("slug", help="nama folder kitab, mis. democratya")
    parser.add_argument("--dpi", type=int, default=200, help="resolusi (bawaan 200)")
    parser.add_argument("--out", type=Path, default=Path("data/kitab"), help="folder induk hasil")
    args = parser.parse_args()

    if not args.pdf.is_file():
        print(f"File tidak ditemukan: {args.pdf}", file=sys.stderr)
        return 1

    tujuan = args.out / args.slug / "gambar"
    tujuan.mkdir(parents=True, exist_ok=True)

    total_byte = 0
    with pymupdf.open(args.pdf) as doc:
        for nomor, halaman in enumerate(doc, start=1):
            pix = halaman.get_pixmap(dpi=args.dpi, colorspace=pymupdf.csGRAY)
            file = tujuan / f"{nomor:04d}.png"
            pix.save(file)
            total_byte += file.stat().st_size
        jumlah = doc.page_count

    print(f"{jumlah} halaman -> {tujuan} ({total_byte / 1024 / 1024:.1f} MB, {args.dpi} DPI)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
