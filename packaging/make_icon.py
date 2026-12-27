"""Build Mote's PNG preview, multi-size Windows ICO and browser ICO.

Mote's approved icon is the vector master in ``mote-icon.svg``. Its 1024 px
render is kept beside it as ``mote-icon-master.png`` so this generator works
offline with only Python and Pillow. The PNG and ICO files are generated
assets: change the masters, then run ``python packaging/make_icon.py``.
"""

from __future__ import annotations

from pathlib import Path
from struct import pack

from PIL import Image


ROOT = Path(__file__).resolve().parent
PUBLIC = ROOT.parent / "public"
SIZE = 1024
ICO_SIZES = (16, 32, 48, 64, 128, 256)


def resample(master: Image.Image, size: int) -> Image.Image:
    return master.resize((size, size), Image.Resampling.LANCZOS)


def dib_frame(frame: Image.Image) -> bytes:
    """Encode a 32-bit bottom-up DIB with its 1-bit transparency mask.

    Each size is resampled directly from the 1024 px master. DIB frames work
    with csc /win32icon, the Windows shell, and System.Drawing.Icon for the
    tray. Keeping the legacy AND mask makes the transparent corners safe even
    in renderers that do not read the 32-bit alpha channel.
    """
    rgba = frame.convert("RGBA")
    width, height = rgba.size
    # "BGRA" is also the little-endian Windows DIB byte order (including alpha).
    pixels = rgba.tobytes("raw", "BGRA")
    rows = b"".join(
        pixels[y * width * 4:(y + 1) * width * 4] for y in reversed(range(height))
    )

    mask_stride = ((width + 31) // 32) * 4
    mask = bytearray(mask_stride * height)
    for y in range(height):
        # DIB rows run from the bottom of the image to the top.
        source_y = height - 1 - y
        target_row = y * mask_stride
        alpha = pixels[source_y * width * 4 + 3::4][:width]
        for x, opacity in enumerate(alpha):
            if opacity < 128:
                mask[target_row + x // 8] |= 0x80 >> (x % 8)

    header = pack("<IiiHHIIiiII", 40, width, height * 2, 1, 32, 0, len(pixels), 0, 0, 0, 0)
    return header + rows + bytes(mask)


def encode_ico(frames: list[Image.Image]) -> bytes:
    payloads = [dib_frame(frame) for frame in frames]
    directory = bytearray(pack("<HHH", 0, 1, len(frames)))
    offset = 6 + 16 * len(frames)
    for frame, payload in zip(frames, payloads):
        width, height = frame.size
        directory.extend(pack("<BBBBHHII", width % 256, height % 256, 0, 0, 1, 32, len(payload), offset))
        offset += len(payload)
    return bytes(directory) + b"".join(payloads)


def load_master() -> Image.Image:
    with Image.open(ROOT / "mote-icon-master.png") as source:
        if source.format != "PNG" or source.mode != "RGBA" or source.size != (SIZE, SIZE):
            raise ValueError("mote-icon-master.png must be the 1024 px RGBA PNG rendered from mote-icon.svg")
        master = source.copy()

    # The rounded tile must leave genuinely transparent corners; otherwise a
    # white or black screenshot background would leak into every icon size.
    for corner in ((0, 0), (SIZE - 1, 0), (0, SIZE - 1), (SIZE - 1, SIZE - 1)):
        if master.getpixel(corner)[3] != 0:
            raise ValueError("mote-icon-master.png must have a transparent background outside the tile")
    return master


def main() -> None:
    master = load_master()
    preview = resample(master, 256)
    preview.save(ROOT / "mote-icon.png", optimize=True)

    frames = [resample(master, size) for size in ICO_SIZES]
    ico_path = ROOT / "mote.ico"
    ico_path.write_bytes(encode_ico(frames))
    # Browsers without SVG favicon support request /favicon.ico from the server.
    (PUBLIC / "favicon.ico").write_bytes(ico_path.read_bytes())


if __name__ == "__main__":
    main()
