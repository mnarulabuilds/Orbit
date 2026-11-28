#!/usr/bin/env python3
"""Regenerates Orbit's app icons from the SVG sources in build/icon-source.

Requires `rsvg-convert` (librsvg) and Pillow:
    brew install librsvg && pip3 install pillow
    python3 scripts/generate-icons.py

Sources:
    icon-macos.svg  macOS icon, drawn on Apple's 1024 px grid (824 px body)
    icon.svg        Windows and Linux icon, larger sizes
    icon-small.svg  simplified artwork for 16-48 px sizes
"""
import subprocess
import tempfile
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
SOURCE = ROOT / 'build' / 'icon-source'


def render(svg: str, size: int, folder: Path) -> Image.Image:
    out = folder / f'{Path(svg).stem}-{size}.png'
    subprocess.run(
        ['rsvg-convert', '-w', str(size), '-h', str(size), str(SOURCE / svg), '-o', str(out)],
        check=True,
    )
    return Image.open(out).convert('RGBA')


def main() -> None:
    with tempfile.TemporaryDirectory() as temp:
        folder = Path(temp)

        # macOS: .icns with every size Finder and the Dock use.
        mac = render('icon-macos.svg', 1024, folder)
        mac.save(ROOT / 'build' / 'icon.icns', sizes=[(16, 16), (32, 32), (64, 64), (128, 128), (256, 256), (512, 512), (1024, 1024)])

        # Windows: .ico mixing the simplified art (small) and full art (large).
        small_sizes = [16, 24, 32, 48]
        large_sizes = [64, 128, 256]
        frames = [render('icon-small.svg', size, folder) for size in small_sizes]
        frames += [render('icon.svg', size, folder) for size in large_sizes]
        frames[-1].save(
            ROOT / 'build' / 'icon.ico',
            sizes=[(size, size) for size in small_sizes + large_sizes],
            append_images=frames[:-1],
        )

        # Linux packages and the electron-builder fallback.
        render('icon.svg', 1024, folder).save(ROOT / 'build' / 'icon.png', optimize=True)

        # Runtime window icon (Windows and Linux) and the development Dock icon.
        render('icon.svg', 512, folder).save(ROOT / 'resources' / 'icon.png', optimize=True)

    print('Icons written to build/ and resources/.')


if __name__ == '__main__':
    main()
