#!/usr/bin/env python3
"""Offline toolbox: PDF, image, form-photo and developer utilities. Files never leave the machine.

  pdf merge OUT IN1 IN2 ...            pdf split IN OUTDIR [--pages 1-3,5]
  pdf compress IN OUT [--dpi 110]      pdf to-images IN OUTDIR [--dpi 150]
  pdf from-images OUT IMG1 IMG2 ...
  img resize IN OUT --width W [--height H]     img compress IN OUT --max-kb N
  img convert IN OUT (format from extension)   img crop IN OUT --box L,T,R,B
  img signature IN OUT.png [--threshold 180]   (scanned signature -> transparent PNG)
  form-photo list | form-photo PRESET IN [OUT]  (exact px + KB rules for application forms)
  text count|upper|lower|title|spaces IN    text diff A B    regex PATTERN IN
  json IN [--minify]   base64 enc|dec IN   hash IN [--algo sha256]   uuid [N]
  url enc|dec VALUE    jwt TOKEN (decode only)    timestamp [EPOCH|ISO]
  calc emi P RATE MONTHS | sip MONTHLY RATE YEARS | gst AMT RATE [incl] | percent PART WHOLE | age YYYY-MM-DD

Needs: pip install pillow pypdf pymupdf
"""
import argparse
import base64
import hashlib
import json
import sys
import uuid
from pathlib import Path

import form_photo  # form-photo presets + KB-targeted JPEG encoder


def _pages(spec: str, n: int) -> list[int]:
    """'1-3,5' -> [0,1,2,4] (validated against page count n)."""
    out = []
    for part in spec.split(","):
        a, _, b = part.partition("-")
        lo, hi = int(a), int(b or a)
        if not 1 <= lo <= hi <= n:
            raise ValueError(f"page range {part} outside 1-{n}")
        out.extend(range(lo - 1, hi))
    return out


def pdf_cmd(a) -> str:
    from pypdf import PdfReader, PdfWriter
    import pymupdf as fitz

    if a.op == "merge":
        w = PdfWriter()
        for f in a.inputs:
            w.append(f)
        w.write(a.out)
        return f"{a.out}: {len(w.pages)} pages"
    if a.op == "split":
        r = PdfReader(a.input)
        Path(a.outdir).mkdir(parents=True, exist_ok=True)
        idx = _pages(a.pages, len(r.pages)) if a.pages else range(len(r.pages))
        for i in idx:
            w = PdfWriter()
            w.add_page(r.pages[i])
            w.write(Path(a.outdir) / f"page_{i + 1}.pdf")
        return f"{len(idx)} pages -> {a.outdir}"
    if a.op == "to-images":
        doc = fitz.open(a.input)
        Path(a.outdir).mkdir(parents=True, exist_ok=True)
        for i, page in enumerate(doc):
            page.get_pixmap(dpi=a.dpi).save(Path(a.outdir) / f"page_{i + 1}.png")
        return f"{len(doc)} images -> {a.outdir}"
    if a.op == "from-images":
        from PIL import Image
        imgs = [Image.open(p).convert("RGB") for p in a.inputs]
        imgs[0].save(a.out, save_all=True, append_images=imgs[1:])
        return f"{a.out}: {len(imgs)} pages"
    if a.op == "compress":
        # ponytail: rasterises pages (text no longer selectable); fine for scans/forms, not for text PDFs.
        src, dst = fitz.open(a.input), fitz.open()
        for page in src:
            pix = page.get_pixmap(dpi=a.dpi)
            new = dst.new_page(width=page.rect.width, height=page.rect.height)
            new.insert_image(new.rect, stream=pix.tobytes("jpeg", jpg_quality=70))
        dst.save(a.out, garbage=4, deflate=True)
        return f"{a.out}: {Path(a.input).stat().st_size // 1024} KB -> {Path(a.out).stat().st_size // 1024} KB"
    raise ValueError(a.op)


def img_cmd(a) -> str:
    from PIL import Image, ImageOps
    img = ImageOps.exif_transpose(Image.open(a.input))
    if a.op == "resize":
        h = a.height or round(img.height * a.width / img.width)
        img = img.resize((a.width, h), Image.LANCZOS)
    elif a.op == "crop":
        img = img.crop(tuple(int(v) for v in a.box.split(",")))
    elif a.op == "signature":
        # Paper -> transparent: pixels lighter than threshold become fully transparent.
        g = img.convert("L")
        img = Image.merge("RGBA", (*Image.new("RGB", g.size, (0, 0, 0)).split(), g.point(lambda v: 255 if v < a.threshold else 0)))
    elif a.op == "compress":
        data = form_photo.encode(img.convert("RGB"), 1, a.max_kb)
        Path(a.out).write_bytes(data)
        return f"{a.out}: {len(data) / 1024:.1f} KB"
    if Path(a.out).suffix.lower() in {".jpg", ".jpeg"}:
        img = img.convert("RGB")
    img.save(a.out)
    return f"{a.out}: {img.width}x{img.height}"


def text_cmd(a) -> str:
    import difflib
    import re
    t = Path(a.input).read_text()
    if a.op == "count":
        return f"words {len(t.split())}  chars {len(t)}  lines {t.count(chr(10)) + 1}"
    if a.op == "spaces":
        return "\n".join(re.sub(r"[ \t]+", " ", ln).strip() for ln in t.splitlines())
    if a.op == "diff":
        o = Path(a.other).read_text()
        return "".join(difflib.unified_diff(t.splitlines(True), o.splitlines(True), a.input, a.other))
    return getattr(t, a.op)()


def calc_cmd(a) -> str:
    from datetime import date
    v = a.args
    if a.op == "emi":  # principal annual_rate% months
        p, r, n = float(v[0]), float(v[1]) / 1200, int(v[2])
        emi = p * r * (1 + r) ** n / ((1 + r) ** n - 1) if r else p / n
        return f"EMI {emi:,.2f}  total {emi * n:,.2f}  interest {emi * n - p:,.2f}"
    if a.op == "sip":  # monthly annual_return% years
        m, r, n = float(v[0]), float(v[1]) / 1200, int(v[2]) * 12
        fv = m * ((1 + r) ** n - 1) / r * (1 + r) if r else m * n
        return f"value {fv:,.2f}  invested {m * n:,.2f}  gain {fv - m * n:,.2f}"
    if a.op == "gst":  # amount rate% [incl]
        amt, rate = float(v[0]), float(v[1])
        base = amt / (1 + rate / 100) if len(v) > 2 and v[2] == "incl" else amt
        return f"base {base:,.2f}  GST {base * rate / 100:,.2f}  total {base * (1 + rate / 100):,.2f}"
    if a.op == "percent":  # part whole
        return f"{float(v[0]) / float(v[1]) * 100:.2f}%"
    b = date.fromisoformat(v[0])  # age YYYY-MM-DD
    t = date.today()
    y = t.year - b.year - ((t.month, t.day) < (b.month, b.day))
    return f"{y} years ({(t - b).days} days)"


def _jwt(a) -> str:
    parts = a.token.split(".")
    dec = lambda s: json.loads(base64.urlsafe_b64decode(s + "=" * (-len(s) % 4)))
    return json.dumps({"header": dec(parts[0]), "payload": dec(parts[1]), "signature_verified": False}, indent=2)


def _timestamp(a) -> str:
    from datetime import datetime, timezone
    if not a.value:
        return str(int(datetime.now(timezone.utc).timestamp()))
    if a.value.isdigit():
        return datetime.fromtimestamp(int(a.value[:10]), timezone.utc).isoformat()
    return str(int(datetime.fromisoformat(a.value).timestamp()))


def _regex(a) -> str:
    import re
    return "\n".join(m.group(0) for m in re.finditer(a.pattern, Path(a.input).read_text())) or "(no matches)"


def _url(a) -> str:
    from urllib.parse import quote, unquote
    return quote(a.value, safe="") if a.mode == "enc" else unquote(a.value)


EXTRA = {"text": text_cmd, "calc": calc_cmd, "jwt": _jwt, "timestamp": _timestamp, "regex": _regex, "url": _url}


def main(argv: list[str]) -> int:
    p = argparse.ArgumentParser(description="Offline toolbox", usage=__doc__)
    sub = p.add_subparsers(dest="cmd", required=True)

    pdf = sub.add_parser("pdf").add_subparsers(dest="op", required=True)
    s = pdf.add_parser("merge"); s.add_argument("out"); s.add_argument("inputs", nargs="+")
    s = pdf.add_parser("split"); s.add_argument("input"); s.add_argument("outdir"); s.add_argument("--pages")
    s = pdf.add_parser("compress"); s.add_argument("input"); s.add_argument("out"); s.add_argument("--dpi", type=int, default=110)
    s = pdf.add_parser("to-images"); s.add_argument("input"); s.add_argument("outdir"); s.add_argument("--dpi", type=int, default=150)
    s = pdf.add_parser("from-images"); s.add_argument("out"); s.add_argument("inputs", nargs="+")

    img = sub.add_parser("img").add_subparsers(dest="op", required=True)
    s = img.add_parser("resize"); s.add_argument("input"); s.add_argument("out"); s.add_argument("--width", type=int, required=True); s.add_argument("--height", type=int)
    s = img.add_parser("compress"); s.add_argument("input"); s.add_argument("out"); s.add_argument("--max-kb", type=int, required=True)
    s = img.add_parser("convert"); s.add_argument("input"); s.add_argument("out")
    s = img.add_parser("crop"); s.add_argument("input"); s.add_argument("out"); s.add_argument("--box", required=True)

    s = sub.add_parser("form-photo"); s.add_argument("rest", nargs="+")
    s = sub.add_parser("json"); s.add_argument("input"); s.add_argument("--minify", action="store_true")
    s = sub.add_parser("base64"); s.add_argument("mode", choices=["enc", "dec"]); s.add_argument("input")
    s = sub.add_parser("hash"); s.add_argument("input"); s.add_argument("--algo", default="sha256")
    s = sub.add_parser("uuid"); s.add_argument("n", nargs="?", type=int, default=1)
    s = img.add_parser("signature"); s.add_argument("input"); s.add_argument("out"); s.add_argument("--threshold", type=int, default=180)
    s = sub.add_parser("text"); s.add_argument("op", choices=["count", "upper", "lower", "title", "spaces", "diff"]); s.add_argument("input"); s.add_argument("other", nargs="?")
    s = sub.add_parser("regex"); s.add_argument("pattern"); s.add_argument("input")
    s = sub.add_parser("url"); s.add_argument("mode", choices=["enc", "dec"]); s.add_argument("value")
    s = sub.add_parser("jwt"); s.add_argument("token")
    s = sub.add_parser("timestamp"); s.add_argument("value", nargs="?")
    s = sub.add_parser("calc"); s.add_argument("op", choices=["emi", "sip", "gst", "percent", "age"]); s.add_argument("args", nargs="+")

    a = p.parse_args(argv[1:])
    if a.cmd in EXTRA:
        try:
            print(EXTRA[a.cmd](a))
        except (OSError, ValueError, KeyError, IndexError) as e:
            print(f"error: {e}", file=sys.stderr)
            return 3
        return 0
    try:
        if a.cmd == "pdf":
            print(pdf_cmd(a))
        elif a.cmd == "img":
            print(img_cmd(a))
        elif a.cmd == "form-photo":
            return form_photo.main(["form_photo.py", *a.rest])
        elif a.cmd == "json":
            obj = json.loads(Path(a.input).read_text())
            print(json.dumps(obj, separators=(",", ":")) if a.minify else json.dumps(obj, indent=2, ensure_ascii=False))
        elif a.cmd == "base64":
            data = Path(a.input).read_bytes()
            sys.stdout.buffer.write(base64.b64encode(data) if a.mode == "enc" else base64.b64decode(data))
        elif a.cmd == "hash":
            print(hashlib.new(a.algo, Path(a.input).read_bytes()).hexdigest())
        elif a.cmd == "uuid":
            print("\n".join(str(uuid.uuid4()) for _ in range(a.n)))
    except (OSError, ValueError, json.JSONDecodeError) as e:
        print(f"error: {e}", file=sys.stderr)
        return 3
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
