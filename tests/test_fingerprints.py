"""Fingerprint test: details that don't name anyone but can link a file to
a device, an app or other files. Cleans fixtures in Chromium with every
fingerprint option on and checks each kind of fingerprint is gone while the
file still works. Writes reports/fingerprints.json.
Run: python tests/test_fingerprints.py"""
import json, os, re, sys, time, zipfile
sys.path.insert(0, os.path.dirname(__file__))
from harness import *

FX = WORK / "fixtures"
OUT = WORK / "fingerprints"
SETTINGS = {"offerZip": False, "meta": {
    "photoLocation": True, "photoCamera": True, "photoDates": True, "keepRotation": True, "docAuthor": True, "docDates": True,
    "pdfInfo": True, "pdfDates": True, "avLocation": True, "avDeviceDates": True,
    "fpIds": True, "fpTools": True, "fpFileDates": True, "fpNames": True, "fpResave": True}}
INPUTS = {"thread.docx": FX / "thread.docx", "deck.pptx": FX / "forensic" / "deck.pptx", "sheet.xlsx": FX / "forensic" / "sheet.xlsx",
          "c2pa.mp4": FX / "c2pa.mp4", "song.mp3": FX / "forensic" / "song.mp3", "doc.pdf": FX / "forensic" / "doc.pdf",
          "PXL_20240501_183012345.jpg": FX / "PXL_20240501_183012345.jpg", "notes.txt": FIX / "notes.txt"}

checks = []
def check(kind, what, ok):
    checks.append({"fingerprint": kind, "check": what, "passed": bool(ok)})
    print(("PASS " if ok else "FAIL ") + f"{kind}: {what}")

def parts(path):
    z = zipfile.ZipFile(path)
    return {n: z.read(n) for n in z.namelist()}

def frames(path):
    return tool("ffmpeg", "-v", "error", "-i", str(path), "-f", "framemd5", "-", text=True).stdout.splitlines()[-30:]


async def main():
    OUT.mkdir(parents=True, exist_ok=True)
    os.utime(FIX / "notes.txt", (1546344000, 1546344000))
    delivered = {}
    async with async_playwright() as p:
        ctx = await launch(p)
        env = await environment(ctx)
        await set_settings(ctx, SETTINGS)
        for name, path in INPUTS.items():
            entry, data, _ = await upload(ctx, path)
            (OUT / name).write_bytes(data)
            delivered[name] = entry
        await ctx.close()

    # Word
    w = parts(OUT / "thread.docx"); allw = b"".join(w.values())
    check("Unique IDs", "Word revision IDs (rsids) removed", b"w:rsid" not in allw)
    check("Unique IDs", "Word document ID and document variables removed", b"FP-DOCID" not in allw and b"FP_docVar" not in allw)
    ids = re.findall(rb'<w:p w14:paraId="(\w+)"', w["word/comments.xml"])
    links = re.findall(rb'w15:paraId="(\w+)"(?: w15:paraIdParent="(\w+)")?', w["word/commentsExtended.xml"])
    check("Unique IDs", "Word paragraph IDs renumbered, comment reply still linked",
          b"5A3C9E11" not in allw and [l[0] for l in links] == ids and links[1][1] == ids[0])
    import docx; docx.Document(str(OUT / "thread.docx"))
    # PowerPoint, Excel
    allp = b"".join(parts(OUT / "deck.pptx").values()); allx = b"".join(parts(OUT / "sheet.xlsx").values())
    check("Unique IDs", "PowerPoint slide and shape creation IDs removed", b"creationId" not in allp)
    check("Unique IDs", "Excel person IDs renumbered", re.search(rb'<person [^>]*id="\{00000000-0000-4000-8000-0+1\}"', allx) is not None)
    check("App and encoder names", "Office app name and version emptied",
          all(re.search(rb"<Application>[^<]+</Application>|<AppVersion>[^<]+", a) is None for a in (allw, allp, allx)))
    import pptx, openpyxl; pptx.Presentation(str(OUT / "deck.pptx")); openpyxl.load_workbook(str(OUT / "sheet.xlsx"))
    # PDF
    pdf = (OUT / "doc.pdf").read_bytes()
    check("Unique IDs", "PDF file ID removed", re.search(rb"/ID\s*\[", pdf) is None)
    # Video and audio
    v = (OUT / "c2pa.mp4").read_bytes()
    check("Unique IDs", "Content credentials (C2PA) box removed from MP4", b"FP_c2pa" not in v)
    check("App and encoder names", "x264 settings text and FFmpeg version removed from MP4",
          b"x264" not in v and re.search(rb"Lav[cf]\d", v) is None)
    check("App and encoder names", "MP4 still decodes to identical frames", frames(OUT / "c2pa.mp4") == frames(FX / "c2pa.mp4"))
    m = (OUT / "song.mp3").read_bytes()
    check("App and encoder names", "MP3 encoder version blanked", re.search(rb"(LAME|Lavc|Lavf)\d", m[:2048]) is None)
    check("App and encoder names", "MP3 still decodes to identical audio", frames(OUT / "song.mp3") == frames(FX / "forensic" / "song.mp3"))
    # Photo
    from PIL import Image
    im, orig = Image.open(OUT / "PXL_20240501_183012345.jpg"), Image.open(FX / "PXL_20240501_183012345.jpg")
    check("Unique IDs", "Photo unique ID removed", 0xA420 not in im.getexif())
    check("Compression traces", "Re-saved photo has new quantization tables", im.quantization != orig.quantization)
    check("Compression traces", "Re-saved photo keeps its rotation (applied to the pixels)", im.size == orig.size[::-1])
    # Names and dates
    check("File names", "PXL_20240501_183012345.jpg delivered as photo.jpg", delivered["PXL_20240501_183012345.jpg"]["name"] == "photo.jpg")
    now = time.time() * 1000
    check("File dates", "Every file delivered with the upload time, not its 2019 date",
          all(now - d["lastModified"] < 10 * 60 * 1000 for d in delivered.values()))
    check("File dates", "Files that need no cleaning get it too (notes.txt)", now - delivered["notes.txt"]["lastModified"] < 10 * 60 * 1000)

    passed = sum(c["passed"] for c in checks)
    print(f"\n{passed}/{len(checks)} passed")
    write_report("fingerprints", {"environment": env, "passed": passed, "total": len(checks), "checks": checks})
    sys.exit(0 if passed == len(checks) else 1)


asyncio.run(main())
