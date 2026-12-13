#!/usr/bin/env python3
"""Resize/compress a photo or signature to an application-form preset (size in px/cm + KB range).

Usage:
  python3 form_photo.py list
  python3 form_photo.py <preset-id> <input-image> [output.jpg]

Needs Pillow (pip install pillow). Runs fully offline; the image never leaves the machine.
"""
import io
import json
import sys
from pathlib import Path

from PIL import Image, ImageOps

PX_PER_CM = 100  # ponytail: ~254 DPI for cm-only presets; portals check KB + aspect, not DPI.
PRESETS = {p["id"]: p for p in json.loads((Path(__file__).parent / "presets.json").read_text())}


def target_size(p: dict, img: Image.Image) -> tuple[int, int]:
    """Pixel box for the preset; keeps original size when the notice gives none."""
    if "wPx" in p:
        return p["wPx"], p["hPx"]
    if "wCm" in p:
        return round(p["wCm"] * PX_PER_CM), round(p["hCm"] * PX_PER_CM)
    return img.size


def encode(img: Image.Image, min_kb: int, max_kb: int) -> bytes:
    """Binary-search JPEG quality so the file lands inside [min_kb, max_kb]."""
    lo, hi, best_q, best_len = 5, 100, None, 0
    while lo <= hi:
        q = (lo + hi) // 2
        buf = io.BytesIO()
        img.save(buf, "JPEG", quality=q, subsampling=0, optimize=True)
        kb = buf.tell() / 1024
        if kb > max_kb:
            hi = q - 1
        else:
            if kb >= min_kb:
                return buf.getvalue()
            best_q, best_len = q, buf.tell()
            lo = q + 1
    if best_q is None:
        raise ValueError(f"cannot get under {max_kb} KB even at lowest quality; use a smaller source image")
    # Best quality that fits is still under the KB floor (small boxes like a 140x60 signature):
    # pad with a JPEG comment segment - still a valid JPEG, portals only check file size.
    need = int(min_kb * 1024) + 512 - best_len
    buf = io.BytesIO()
    img.save(buf, "JPEG", quality=best_q, subsampling=0, optimize=True, comment=b" " * min(need, 65000))
    if not (min_kb * 1024 <= buf.tell() <= max_kb * 1024):
        raise ValueError(f"could not fit {min_kb}-{max_kb} KB (got {buf.tell()/1024:.1f} KB)")
    return buf.getvalue()


def main(argv: list[str]) -> int:
    if len(argv) < 2 or argv[1] in {"-h", "--help"}:
        print(__doc__)
        return 1
    if argv[1] == "list":
        for p in PRESETS.values():
            size = f'{p.get("wPx", "")}x{p.get("hPx", "")} px' if "wPx" in p else (
                f'{p["wCm"]}x{p["hCm"]} cm' if "wCm" in p else "any size")
            flag = "verified" if p["verified"] else "UNVERIFIED - check your notice"
            print(f'{p["id"]:12} {p["minKB"]}-{p["maxKB"]} KB  {size:14} {flag}')
        return 0
    if len(argv) < 3:
        print(__doc__)
        return 1
    preset = PRESETS.get(argv[1])
    if preset is None:
        print(f"unknown preset {argv[1]!r}; run: form_photo.py list", file=sys.stderr)
        return 2
    src = Path(argv[2])
    out = Path(argv[3]) if len(argv) > 3 else src.with_name(f"{src.stem}_{preset['id']}.jpg")
    try:
        img = ImageOps.exif_transpose(Image.open(src)).convert("RGB")
        img = ImageOps.fit(img, target_size(preset, img), Image.LANCZOS)  # centre-crop to aspect
        data = encode(img, preset["minKB"], preset["maxKB"])
    except (OSError, ValueError) as e:
        print(f"error: {e}", file=sys.stderr)
        return 3
    out.write_bytes(data)
    print(f"{out}  {img.size[0]}x{img.size[1]} px  {len(data)/1024:.1f} KB  ({preset['name']})")
    if not preset["verified"]:
        print(f"warning: preset not verified against an official notice: {preset['note']}")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
