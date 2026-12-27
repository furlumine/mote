"""Build the 1280×640 GitHub social preview image for Mote."""

from __future__ import annotations

from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont


ROOT = Path(__file__).resolve().parent.parent
W, H = 1280, 640
FONTS = Path("C:/Windows/Fonts")

BG = (7, 9, 13)
INK = (243, 240, 231)
MUTED = (154, 163, 174)
SUBTLE = (96, 108, 123)
ACCENT = (200, 255, 98)
CORAL = (255, 137, 113)


def font(name: str, size: int) -> ImageFont.FreeTypeFont:
    return ImageFont.truetype(str(FONTS / name), size=size)


def background() -> Image.Image:
    yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
    image = np.zeros((H, W, 3), dtype=np.float32)
    image[:] = BG

    def glow(cx: float, cy: float, rx: float, ry: float, colour: tuple[int, int, int], opacity: float) -> None:
        distance = ((xx - cx) / rx) ** 2 + ((yy - cy) / ry) ** 2
        alpha = np.clip(1 - distance, 0, 1) ** 2 * opacity
        for channel in range(3):
            image[..., channel] = image[..., channel] * (1 - alpha) + colour[channel] * alpha

    glow(1170, -20, 560, 400, CORAL, 0.28)
    glow(50, 690, 590, 430, ACCENT, 0.15)
    glow(690, 350, 360, 340, (75, 103, 255), 0.10)
    base = Image.fromarray(np.uint8(np.clip(image, 0, 255)), "RGB").convert("RGBA")

    dots = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    draw = ImageDraw.Draw(dots)
    for x in range(20, W, 32):
        for y in range(16, H, 32):
            draw.ellipse((x, y, x + 1, y + 1), fill=(255, 255, 255, 10))
    return Image.alpha_composite(base, dots)


def cover(image: Image.Image, size: tuple[int, int]) -> Image.Image:
    target_w, target_h = size
    source_ratio = image.width / image.height
    target_ratio = target_w / target_h
    if source_ratio > target_ratio:
        crop_w = round(image.height * target_ratio)
        left = (image.width - crop_w) // 2
        box = (left, 0, left + crop_w, image.height)
    else:
        crop_h = round(image.width / target_ratio)
        top = (image.height - crop_h) // 2
        box = (0, top, image.width, top + crop_h)
    return image.crop(box).resize(size, Image.Resampling.LANCZOS)


def rounded_mask(size: tuple[int, int], radius: int, scale: int = 4) -> Image.Image:
    width, height = size
    big = Image.new("L", (width * scale, height * scale), 0)
    ImageDraw.Draw(big).rounded_rectangle(
        (0, 0, width * scale - 1, height * scale - 1),
        radius=radius * scale,
        fill=255,
    )
    return big.resize(size, Image.Resampling.LANCZOS)


def paste_card(
    canvas: Image.Image,
    artwork: Image.Image,
    x: int,
    y: int,
    width: int,
    height: int,
    radius: int,
    label: str,
    label_font: ImageFont.FreeTypeFont,
) -> None:
    shadow = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    ImageDraw.Draw(shadow).rounded_rectangle(
        (x - 5, y + 14, x + width + 5, y + height + 18), radius=radius, fill=(0, 0, 0, 175)
    )
    canvas.alpha_composite(shadow.filter(ImageFilter.GaussianBlur(25)))

    art = cover(artwork, (width, height))
    canvas.paste(art, (x, y), rounded_mask((width, height), radius))

    border = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    ImageDraw.Draw(border).rounded_rectangle(
        (x, y, x + width - 1, y + height - 1),
        radius=radius,
        outline=(255, 255, 255, 40),
        width=2,
    )
    canvas.alpha_composite(border)

    draw = ImageDraw.Draw(canvas)
    label_text = label
    text_width = draw.textlength(label_text, font=label_font)
    pill_w = round(text_width) + 26
    pill_h = 29
    pill_x, pill_y = x + 16, y + 14
    draw.rounded_rectangle(
        (pill_x, pill_y, pill_x + pill_w, pill_y + pill_h),
        radius=10,
        fill=(7, 10, 15, 225),
        outline=(255, 255, 255, 38),
        width=1,
    )
    draw.text((pill_x + 13, pill_y + 7), label_text, font=label_font, fill=ACCENT)


def draw_tracking(
    draw: ImageDraw.ImageDraw,
    xy: tuple[float, float],
    text: str,
    typeface: ImageFont.FreeTypeFont,
    fill: tuple[int, int, int],
    tracking: float = 0.0,
) -> float:
    x, y = xy
    for character in text:
        draw.text((x, y), character, font=typeface, fill=fill, anchor="lt")
        x += draw.textlength(character, font=typeface) + tracking
    return x


def main() -> None:
    out_dir = ROOT / "github"
    out_dir.mkdir(parents=True, exist_ok=True)

    image = background()
    draw = ImageDraw.Draw(image)

    # Brand row
    icon = Image.open(ROOT / "packaging" / "mote-icon.png").convert("RGBA").resize((60, 60), Image.Resampling.LANCZOS)
    image.alpha_composite(icon, (76, 59))
    draw = ImageDraw.Draw(image)
    wordmark_font = font("seguisb.ttf", 22)
    end_x = draw_tracking(draw, (153, 79), "MOTE", wordmark_font, INK, 5.0)
    draw.line((end_x + 10, 78, end_x + 10, 106), fill=(91, 100, 113), width=1)
    cn_font = font("msyh.ttc", 20)
    draw.text((end_x + 25, 78), "光尘", font=cn_font, fill=MUTED, anchor="lt")

    mono_11 = font("consola.ttf", 12)
    mono_13 = font("consola.ttf", 13)
    draw_tracking(draw, (79, 148), "LOCAL TEXT & IMAGE RENDERER", mono_13, (156, 170, 180), 2.0)

    # Headline
    headline_font = font("georgia.ttf", 82)
    italic_font = font("georgiai.ttf", 89)
    draw.text((70, 174), "Text, turned", font=headline_font, fill=INK, anchor="lt")
    draw.text((70, 255), "to light.", font=italic_font, fill=ACCENT, anchor="lt")

    body_font = font("segoeui.ttf", 21)
    detail_font = font("segoeui.ttf", 17)
    draw.text((77, 365), "A local particle renderer for words and images.", font=body_font, fill=(194, 200, 203), anchor="lt")
    draw.text((78, 399), "Studio  ·  HTTP API  ·  Windows app  ·  22 KB embed", font=detail_font, fill=(139, 150, 162), anchor="lt")

    # Capability pills
    pill_font = font("consola.ttf", 12)
    pills = ["TEXT + IMAGES", "GRADIENTS", "HTTP API", "22 KB EMBED"]
    pill_x = 78
    pill_y = 478
    for label in pills:
        width = round(draw.textlength(label, font=pill_font)) + 24
        draw.rounded_rectangle(
            (pill_x, pill_y, pill_x + width, pill_y + 34),
            radius=17,
            fill=(13, 17, 24, 220),
            outline=(46, 56, 69, 255),
            width=1,
        )
        draw.text((pill_x + 12, pill_y + 10), label, font=pill_font, fill=(190, 201, 205))
        pill_x += width + 8

    draw_tracking(draw, (79, 594), "v0.1.0  ·  WINDOWS x64  ·  NODE 22+  ·  MODERN BROWSERS", mono_11, SUBTLE, 1.0)

    # Two real crops from the Mote screenshots on the right.
    studio = Image.open(ROOT / "docs" / "screenshots" / "studio.png").convert("RGB")
    embedded = Image.open(ROOT / "docs" / "screenshots" / "embedded.png").convert("RGB")
    heart = studio.crop((581, 198, 1283, 576))
    text = embedded.crop((196, 285, 1079, 756))

    label_font = font("seguisb.ttf", 12)
    paste_card(image, heart, 648, 58, 576, 310, 25, "IMAGE → PARTICLES", label_font)
    paste_card(image, text, 800, 386, 424, 226, 23, "TEXT → PARTICLES", label_font)

    final = image.convert("RGB")
    final.save(out_dir / "social-preview.png", optimize=True)
    print(f"Wrote {out_dir / 'social-preview.png'} ({final.width}×{final.height})")


if __name__ == "__main__":
    main()
