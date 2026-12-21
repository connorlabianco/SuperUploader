"""Forensic metadata test. Each fixture has a unique marker planted in every
metadata field. A marker counts as planted only if recover.py finds it in
the original. Each file is then cleaned by the extension in Chromium, once
with the default settings and once with every option on, and recover.py
tries again: raw bytes as ASCII and UTF-16, every zlib stream, every zip
member (including entries the zip index no longer lists), every earlier
save of a PDF, the PDF fully decompressed by qpdf with unreferenced objects
kept, and what ffprobe reports. The cleaned files are also checked to
still open, look and play the same.
Writes reports/metadata_recovery.json. Run: python tests/test_metadata.py"""
import json, os, subprocess, sys, zipfile
sys.path.insert(0, os.path.dirname(__file__))
from harness import *
from recover import found

FORENSIC = WORK / "fixtures" / "forensic"
FILES = {"jpg": "photo.jpg", "png": "graphic.png", "webp": "pic.webp", "pdf": "doc.pdf", "docx": "report.docx",
         "xlsx": "sheet.xlsx", "pptx": "deck.pptx", "mp4": "clip.mp4", "mov": "iphone.mov", "m4a": "voice.m4a", "mp3": "song.mp3"}
NAMES = {"jpg": "JPEG", "png": "PNG", "webp": "WebP", "pdf": "PDF", "docx": "Word", "xlsx": "Excel",
         "pptx": "PowerPoint", "mp4": "MP4 video", "mov": "MOV (iPhone style)", "m4a": "M4A audio", "mp3": "MP3"}
# Location written as coordinates also counts as a marker.
EXTRA = {"mp4": ["40.7128"], "mov": ["51.5074"]}

DEFAULT = {}  # the extension's own defaults
EVERYTHING = {"meta": {"photoLocation": True, "photoCamera": True, "photoDates": True, "keepRotation": True,
                       "photoColorProfile": True, "docAuthor": True, "docDates": True, "docComments": True,
                       "pdfInfo": True, "pdfDates": True, "avLocation": True, "avDeviceDates": True}}


def valid(fmt, original, cleaned):
    """Whether the cleaned file still works and shows the same thing."""
    if fmt in ("jpg", "png", "webp"):
        from PIL import Image, ImageChops
        a, b = Image.open(original), Image.open(cleaned)
        return ImageChops.difference(a.convert("RGB"), b.convert("RGB")).getbbox() is None and b.getexif().get(0x0112) == a.getexif().get(0x0112)
    if fmt == "pdf":
        text = lambda p: tool("pdftotext", "-q", str(p), "-").stdout
        return tool("qpdf", "--check", str(cleaned)).returncode == 0 and text(original) == text(cleaned)
    if fmt in ("docx", "xlsx", "pptx"):
        z = zipfile.ZipFile(cleaned)
        if any(tool("xmllint", "--noout", "-", input=z.read(n)).returncode for n in z.namelist() if n.endswith((".xml", ".rels"))):
            return False
        import docx, openpyxl, pptx
        {"docx": docx.Document, "xlsx": openpyxl.load_workbook, "pptx": pptx.Presentation}[fmt](str(cleaned))
        return True
    frames = lambda p: tool("ffmpeg", "-v", "error", "-i", str(p), "-f", "framemd5", "-", text=True).stdout.splitlines()[-30:]
    return frames(original) == frames(cleaned) and not tool("ffmpeg", "-v", "error", "-i", str(cleaned), "-f", "null", "-", text=True).stderr.strip()


async def clean_all(ctx, settings, out):
    await set_settings(ctx, {**settings, "offerZip": False})
    out.mkdir(parents=True, exist_ok=True)
    for name in FILES.values():
        entry, data, _ = await upload(ctx, FORENSIC / name)
        if data is None:
            raise SystemExit(f"{name}: nothing was delivered")
        (out / name).write_bytes(data)


async def main():
    markers = json.loads((FORENSIC / "markers.json").read_text())
    async with async_playwright() as p:
        ctx = await launch(p)
        env = await environment(ctx)
        await clean_all(ctx, DEFAULT, WORK / "metadata" / "default")
        await clean_all(ctx, EVERYTHING, WORK / "metadata" / "everything")
        await ctx.close()

    rows = []
    for fmt, name in FILES.items():
        candidates = sorted(set(markers[fmt]) | set(EXTRA.get(fmt, [])))
        planted = found(FORENSIC / name, candidates)
        left_default = found(WORK / "metadata" / "default" / name, planted)
        left_all = found(WORK / "metadata" / "everything" / name, planted)
        rows.append({
            "format": NAMES[fmt], "planted": len(planted),
            "recovered_default": len(left_default), "recovered_everything": len(left_all),
            "kept_by_default": sorted(m.replace(f"MK_{fmt}_", "") for m in left_default),
            "still_works_default": valid(fmt, FORENSIC / name, WORK / "metadata" / "default" / name),
            "still_works_everything": valid(fmt, FORENSIC / name, WORK / "metadata" / "everything" / name),
        })
        print(f"{name:12} planted {len(planted):3}  left: default {len(left_default)}, everything {len(left_all)}")
    total = {k: sum(r[k] for r in rows) for k in ("planted", "recovered_default", "recovered_everything")}
    write_report("metadata_recovery", {"environment": env, "formats": rows, "total": total})
    ok = total["recovered_everything"] == 0 and all(r["still_works_default"] and r["still_works_everything"] for r in rows)
    sys.exit(0 if ok else 1)


asyncio.run(main())
