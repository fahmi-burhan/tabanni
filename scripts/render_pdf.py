"""Render setiap halaman PDF menjadi PNG abu-abu.

Pemakaian:
    python scripts/render_pdf.py data/pdf/democratya.pdf democratya
    python scripts/render_pdf.py data/pdf/democratya.pdf democratya --dpi 200 --out data/books

Hasil: <out>/<slug>/images/0001.png, 0002.png, ... (nomor = urutan halaman PDF).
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
    parser.add_argument("--out", type=Path, default=Path("data/books"), help="folder induk hasil")
    args = parser.parse_args()

    if not args.pdf.is_file():
        print(f"File tidak ditemukan: {args.pdf}", file=sys.stderr)
        return 1

    target = args.out / args.slug / "images"
    target.mkdir(parents=True, exist_ok=True)

    total_bytes = 0
    with pymupdf.open(args.pdf) as doc:
        for number, page in enumerate(doc, start=1):
            pix = page.get_pixmap(dpi=args.dpi, colorspace=pymupdf.csGRAY)
            file = target / f"{number:04d}.png"
            pix.save(file)
            total_bytes += file.stat().st_size
        page_count = doc.page_count

    print(f"{page_count} halaman -> {target} ({total_bytes / 1024 / 1024:.1f} MB, {args.dpi} DPI)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
