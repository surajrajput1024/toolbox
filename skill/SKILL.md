---
name: toolbox
description: Offline everyday file and data toolbox - merge, split, compress and convert PDFs; resize, compress, crop, convert images; clean scanned signatures; hit exact photo size/KB rules for application forms; text, JSON, Base64, hash, UUID, URL, JWT, timestamp; EMI, SIP, GST, percent and age calculators. Use for any of these jobs; files never leave the machine.
---

# Toolbox

One script, `toolbox.py`, for the small file and data jobs people hit every day. Everything runs locally; nothing is uploaded.

Setup once: `pip install pillow pypdf pymupdf` (Python 3.9+).

## Commands

| Job | Command |
|---|---|
| Merge PDFs | `python3 toolbox.py pdf merge out.pdf a.pdf b.pdf` |
| Split / pick pages | `python3 toolbox.py pdf split in.pdf outdir --pages 1-3,5` |
| Compress PDF (scans) | `python3 toolbox.py pdf compress in.pdf out.pdf --dpi 110` |
| PDF to images | `python3 toolbox.py pdf to-images in.pdf outdir --dpi 150` |
| Images to PDF | `python3 toolbox.py pdf from-images out.pdf 1.jpg 2.jpg` |
| Resize image | `python3 toolbox.py img resize in.jpg out.jpg --width 800` |
| Compress to size | `python3 toolbox.py img compress in.jpg out.jpg --max-kb 200` |
| Convert format | `python3 toolbox.py img convert in.png out.webp` |
| Crop | `python3 toolbox.py img crop in.jpg out.jpg --box L,T,R,B` |
| Signature to transparent PNG | `python3 toolbox.py img signature scan.jpg sign.png` |
| Form photo (exact px + KB) | `python3 toolbox.py form-photo list`, then `form-photo <preset> in.jpg` |
| Text | `text count|upper|lower|title|spaces file`, `text diff a b`, `regex PATTERN file` |
| Developer | `json file [--minify]`, `base64 enc|dec file`, `hash file`, `uuid 5`, `url enc|dec V`, `jwt TOKEN`, `timestamp [V]` |
| Calculators | `calc emi 1000000 9 240`, `calc sip 10000 12 10`, `calc gst 1180 18 incl`, `calc percent 45 60`, `calc age 1998-05-10` |

## Rules for the agent

1. Pick the command from the table; ask only for missing inputs (file, size limit, page range).
2. Report the output path and the size/result line the script prints.
3. `pdf compress` turns pages into images (text stops being selectable); say so before using it on text documents.
4. `form-photo` prints a warning for presets not confirmed against an official notice; pass that warning on. Preset sources are in `presets.json` (`src`).
5. `jwt` only decodes; it never verifies the signature.
6. Exit code 3 with `error: ...` means bad input; show the message and ask for a fix.

