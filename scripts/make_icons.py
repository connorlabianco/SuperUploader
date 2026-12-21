"""Draws the SuperUploader toolbar icons (16, 32, 48 and 128 px).

Run from the repo root:  python3 scripts/make_icons.py
Needs Pillow:            pip install pillow
"""
from pathlib import Path

from PIL import Image, ImageDraw

BLUE = (26, 115, 232, 255)   # Google blue, matches Chrome's accent
WHITE = (255, 255, 255, 255)
SIZES = [16, 32, 48, 128]
SCALE = 8                    # draw large, then shrink, for smooth edges

OUT = Path(__file__).resolve().parent.parent / "icons"


def draw_icon(size: int) -> Image.Image:
    s = size * SCALE
    img = Image.new("RGBA", (s, s), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)

    # Rounded blue square
    d.rounded_rectangle([0, 0, s - 1, s - 1], radius=int(s * 0.22), fill=BLUE)

    w = max(int(s * 0.09), 1)  # line thickness
    cx = s // 2

    # Arrow shaft
    top, bottom = int(s * 0.20), int(s * 0.62)
    d.line([(cx, top), (cx, bottom)], fill=WHITE, width=w)
    # Arrow head
    head = int(s * 0.17)
    d.line([(cx - head, top + head), (cx, top)], fill=WHITE, width=w, joint="curve")
    d.line([(cx + head, top + head), (cx, top)], fill=WHITE, width=w, joint="curve")
    # Tray under the arrow
    left, right = int(s * 0.22), int(s * 0.78)
    tray_top, tray_bottom = int(s * 0.58), int(s * 0.80)
    d.line(
        [(left, tray_top), (left, tray_bottom), (right, tray_bottom), (right, tray_top)],
        fill=WHITE,
        width=w,
        joint="curve",
    )

    # Round caps on every line end and corner, so joins look clean
    r = w / 2
    for x, y in [
        (cx, top), (cx, bottom), (cx - head, top + head), (cx + head, top + head),
        (left, tray_top), (left, tray_bottom), (right, tray_bottom), (right, tray_top),
    ]:
        d.ellipse([x - r, y - r, x + r, y + r], fill=WHITE)

    return img.resize((size, size), Image.LANCZOS)


def store_icon() -> Image.Image:
    """The 128 px icon: Chrome Web Store guidelines ask for 96 px of
    artwork with 16 px of transparent padding on each side."""
    img = Image.new("RGBA", (128, 128), (0, 0, 0, 0))
    img.paste(draw_icon(96), (16, 16))
    return img


def main() -> None:
    OUT.mkdir(exist_ok=True)
    for size in SIZES:
        icon = store_icon() if size == 128 else draw_icon(size)
        icon.save(OUT / f"icon{size}.png")
        print(f"wrote icons/icon{size}.png")


if __name__ == "__main__":
    main()
