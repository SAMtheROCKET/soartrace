"""Render the Soartrace glider mark to app and web icon assets.

Requires Pillow and NumPy. The vector paths below also produce the editable SVG.
"""

from __future__ import annotations

import math
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw


ROOT = Path(__file__).resolve().parents[1]
SIZE = 1024
UPSCALE = 2
BACKGROUND = "#081d27"
MARK = "#f5faf7"
GLIDER_CENTER = (560, 400)
GLIDER_ANGLE = math.radians(27)

# A high-aspect-ratio sailplane viewed from above, facing upper right.
WING = [
    (-356, -11), (-364, 3), (-358, 17), (-342, 23), (-250, 25),
    (-120, 31), (-26, 42), (26, 42), (120, 31), (250, 25),
    (342, 23), (358, 17), (364, 3), (356, -11), (235, -10),
    (110, -8), (0, -12), (-110, -8), (-235, -10),
]
FUSELAGE = [
    (0, -181), (-7, -165), (-13, -129), (-17, -48), (-14, 34),
    (-10, 113), (-5, 167), (0, 185), (5, 167), (10, 113),
    (14, 34), (17, -48), (13, -129), (7, -165),
]
TAILPLANE = [
    (-110, 143), (-116, 151), (-111, 161), (-22, 163), (0, 171),
    (22, 163), (111, 161), (116, 151), (110, 143), (22, 146),
    (0, 144), (-22, 146),
]


def cubic(t: float) -> tuple[float, float]:
    p0, p1, p2, p3 = (150, 836), (306, 850), (344, 669), (482, 562)
    u = 1 - t
    return (
        u**3 * p0[0] + 3 * u * u * t * p1[0] + 3 * u * t * t * p2[0] + t**3 * p3[0],
        u**3 * p0[1] + 3 * u * u * t * p1[1] + 3 * u * t * t * p2[1] + t**3 * p3[1],
    )


def rotated(local: tuple[float, float]) -> tuple[float, float]:
    x, y = local
    c, s = math.cos(GLIDER_ANGLE), math.sin(GLIDER_ANGLE)
    return (GLIDER_CENTER[0] + c * x - s * y, GLIDER_CENTER[1] + s * x + c * y)


def scaled(point: tuple[float, float], scale: float) -> tuple[int, int]:
    return (
        round(((point[0] - SIZE / 2) * scale + SIZE / 2) * UPSCALE),
        round(((point[1] - SIZE / 2) * scale + SIZE / 2) * UPSCALE),
    )


def render(scale: float, solid_background: bool) -> Image.Image:
    pixels = SIZE * UPSCALE
    canvas = Image.new("RGBA", (pixels, pixels), BACKGROUND if solid_background else (0, 0, 0, 0))
    trail_mask = Image.new("L", (pixels, pixels), 0)
    draw_mask = ImageDraw.Draw(trail_mask)
    points = [scaled(cubic(i / 600), scale) for i in range(601)]
    width = round(22 * scale * UPSCALE)
    draw_mask.line(points, fill=255, width=width, joint="curve")
    radius = width // 2
    for point in (points[0], points[-1]):
        draw_mask.ellipse((point[0] - radius, point[1] - radius, point[0] + radius, point[1] + radius), fill=255)

    # Gradient opacity follows the trail direction. Its far end disappears completely.
    start = np.array(points[0], dtype=np.float32)
    end = np.array(points[-1], dtype=np.float32)
    yy, xx = np.ogrid[:pixels, :pixels]
    progress = ((xx - start[0]) * (end[0] - start[0]) + (yy - start[1]) * (end[1] - start[1])) / float(np.sum((end - start) ** 2))
    alpha = (np.asarray(trail_mask, dtype=np.float32) * np.clip(progress, 0, 1) ** 1.4 * 0.72).astype(np.uint8)
    trail = Image.new("RGBA", (pixels, pixels), MARK)
    trail.putalpha(Image.fromarray(alpha, "L"))
    canvas.alpha_composite(trail)

    shape = ImageDraw.Draw(canvas)
    for polygon in (FUSELAGE, WING, TAILPLANE):
        shape.polygon([scaled(rotated(point), scale) for point in polygon], fill=MARK)
    return canvas.resize((SIZE, SIZE), Image.Resampling.LANCZOS)


def svg() -> str:
    def points(polygon: list[tuple[int, int]]) -> str:
        return " ".join(f"{x},{y}" for x, y in polygon)

    return f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024" role="img" aria-labelledby="title">
  <title id="title">Soartrace soaring glider with a fading flight trail</title>
  <defs><linearGradient id="trail-fade" gradientUnits="userSpaceOnUse" x1="150" y1="836" x2="482" y2="562">
    <stop offset="0" stop-color="{MARK}" stop-opacity="0"/>
    <stop offset="1" stop-color="{MARK}" stop-opacity=".72"/>
  </linearGradient></defs>
  <rect width="1024" height="1024" fill="{BACKGROUND}"/>
  <path d="M150 836 C306 850 344 669 482 562" fill="none" stroke="url(#trail-fade)" stroke-width="22" stroke-linecap="round"/>
  <g fill="{MARK}" transform="translate(560 400) rotate(27)">
    <polygon points="{points(FUSELAGE)}"/>
    <polygon points="{points(WING)}"/>
    <polygon points="{points(TAILPLANE)}"/>
  </g>
</svg>
'''


def main() -> None:
    (ROOT / "assets" / "soartrace-mark.svg").write_text(svg(), encoding="utf-8")
    icon = render(scale=1, solid_background=True).convert("RGB")
    for relative in (
        "assets/icon.png",
        "iphone-web/dist/icon.png",
        "iphone-web/expo-host/assets/soartrace-icon.png",
    ):
        icon.save(ROOT / relative, "PNG", optimize=True)
    render(scale=0.8, solid_background=False).save(ROOT / "assets/adaptive-icon.png", "PNG", optimize=True)


if __name__ == "__main__":
    main()
