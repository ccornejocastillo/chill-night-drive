#!/usr/bin/env python3
"""Chroma-key a Nano Banana image: remove the pure green (#00FF00) background.

Usage:
    python3 tools/key_asset.py <input image> <output.webp> [--screen] [--quality 92]

    --screen   also paint pure magenta (#FF00FF) areas dark, for screens the game draws over
               (the cockpit's touchscreen). Magenta fringes at the bezel are cleaned too.

Steps (see docs/design.md §6):
    1. alpha from greenness: alpha = 1 - clamp((g - max(r, b) - 40) / 60)
    2. shrink the matte 1 px (MinFilter 3) and soften it (0.6 px blur)
    3. despill: g = min(g, max(r, b)), so edges lose the green halo

Requires: pip install pillow numpy
"""
import argparse

import numpy as np
from PIL import Image, ImageFilter

SCREEN_DARK = np.array([6, 12, 22], float)  # colour of a switched-off screen


def key(img: Image.Image, screen: bool = False) -> Image.Image:
    a = np.asarray(img.convert("RGB")).astype(float)
    r, g, b = a[..., 0], a[..., 1], a[..., 2]

    # 1-2. matte from greenness, shrunk and softened
    alpha = np.clip(1 - ((g - np.maximum(r, b)) - 40) / 60, 0, 1)
    matte = (
        Image.fromarray((alpha * 255).astype("uint8"))
        .filter(ImageFilter.MinFilter(3))
        .filter(ImageFilter.GaussianBlur(0.6))
    )

    # 3. despill
    rgb = np.dstack([r, np.minimum(g, np.maximum(r, b)), b])

    if screen:
        # how magenta a pixel is (red and blue high, green low), grown 1 px to catch the fringe
        m = np.clip(((np.minimum(r, b) - g) - 8) / 35, 0, 1)
        m = np.asarray(Image.fromarray((m * 255).astype("uint8")).filter(ImageFilter.MaxFilter(3))).astype(float) / 255
        rgb = rgb * (1 - m[..., None]) + SCREEN_DARK * m[..., None]

    return Image.fromarray(np.dstack([rgb, np.asarray(matte)]).astype("uint8"), "RGBA")


def main() -> None:
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("src")
    p.add_argument("dst")
    p.add_argument("--screen", action="store_true", help="paint magenta areas as a dark screen")
    p.add_argument("--quality", type=int, default=92)
    args = p.parse_args()
    key(Image.open(args.src), args.screen).save(args.dst, quality=args.quality)
    print(f"wrote {args.dst}")


if __name__ == "__main__":
    main()
