"""Unique-upload test. With "Make every upload unique" on, each fixture is
uploaded twice. The two uploads must have different SHA-256 hashes (from
each other and from the original) and the same content: pixels, decoded
frames, PDF text and rendering, zip members. Images are also loaded in
Chromium to make sure the browser still shows them.
Writes reports/unique_uploads.json. Run: python tests/test_unique.py"""
import hashlib, os, sys, zipfile
sys.path.insert(0, os.path.dirname(__file__))
from harness import *

FX = WORK / "fixtures"
OUT = WORK / "unique"
INPUTS = {
    "JPEG": FX / "forensic" / "photo.jpg", "PNG": FX / "forensic" / "graphic.png",
    "WebP (extended)": FX / "forensic" / "pic.webp", "WebP (plain, lossless)": FX / "lossless.webp",
    "WebP (plain, lossy)": FX / "lossy.webp", "GIF (animated)": FX / "anim.gif",
    "PDF": FX / "forensic" / "doc.pdf", "PDF (form, bookmarks)": FX / "form.pdf",
    "MP4": FX / "forensic" / "clip.mp4", "MOV": FX / "forensic" / "iphone.mov", "M4A": FX / "forensic" / "voice.m4a",
    "MP3": FX / "forensic" / "song.mp3", "Word": FX / "forensic" / "report.docx", "Excel": FX / "forensic" / "sheet.xlsx",
    "PowerPoint": FX / "forensic" / "deck.pptx", "Zip": FX / "bundle.zip", "Plain text": FIX / "notes.txt",
}
IMAGES = ("JPEG", "PNG", "WebP (extended)", "WebP (plain, lossless)", "WebP (plain, lossy)", "GIF (animated)")
sha = lambda p: hashlib.sha256(Path(p).read_bytes()).hexdigest()


def same_content(kind, a, b):
    if kind in IMAGES:
        from PIL import Image, ImageChops, ImageSequence
        fa = [f.convert("RGBA") for f in ImageSequence.Iterator(Image.open(a))]
        fb = [f.convert("RGBA") for f in ImageSequence.Iterator(Image.open(b))]
        return len(fa) == len(fb) and all(ImageChops.difference(x, y).getbbox() is None for x, y in zip(fa, fb))
    if kind.startswith("PDF"):
        text = lambda p: tool("pdftotext", "-q", str(p), "-").stdout
        render = lambda p: tool("pdftoppm", "-q", "-r", "30", "-png", str(p)).stdout
        return all(tool("qpdf", "--check", str(p)).returncode == 0 for p in (a, b)) and text(a) == text(b) and render(a) == render(b)
    if kind in ("MP4", "MOV", "M4A", "MP3"):
        frames = lambda p: tool("ffmpeg", "-v", "error", "-i", str(p), "-f", "framemd5", "-", text=True).stdout.splitlines()[-30:]
        return frames(a) == frames(b)
    if kind in ("Word", "Excel", "PowerPoint", "Zip"):
        za, zb = zipfile.ZipFile(a), zipfile.ZipFile(b)
        return za.testzip() is None and zb.testzip() is None and za.namelist() == zb.namelist() and all(za.read(n) == zb.read(n) for n in za.namelist())
    return Path(a).read_bytes() == Path(b).read_bytes()


async def main():
    OUT.mkdir(parents=True, exist_ok=True)
    async with async_playwright() as p:
        ctx = await launch(p)
        env = await environment(ctx)
        await set_settings(ctx, {"offerZip": False, "meta": {"fpUnique": True}})
        for round_ in (1, 2):
            for kind, path in INPUTS.items():
                _, data, _ = await upload(ctx, path)
                (OUT / f"{round_}_{path.name}").write_bytes(data)
        # Does Chromium still show the changed images?
        page = await open_page(ctx, "multi.html")
        renders = {}
        for kind in IMAGES:
            url = WORK_URL + f"unique/1_{INPUTS[kind].name}"
            renders[kind] = await page.evaluate("(u) => new Promise(ok => { const i = new Image(); i.onload = () => ok(i.naturalWidth > 0); i.onerror = () => ok(false); i.src = u; })", url)
        await ctx.close()

    rows = []
    for kind, path in INPUTS.items():
        a, b = OUT / f"1_{path.name}", OUT / f"2_{path.name}"
        hashes = {sha(path), sha(a), sha(b)}
        row = {"format": kind, "new_hash_each_upload": len(hashes) == 3, "content_identical": same_content(kind, a, b)}
        if kind in IMAGES:
            row["shows_in_chromium"] = renders[kind]
        rows.append(row)
        print(f"{kind:24} unique={row['new_hash_each_upload']!s:5} same content={row['content_identical']}")
    supported = [r for r in rows if r["format"] != "Plain text"]
    ok = all(r["new_hash_each_upload"] and r["content_identical"] and r.get("shows_in_chromium", True) for r in supported)
    write_report("unique_uploads", {"environment": env, "formats": rows,
                                    "unique_formats": sum(r["new_hash_each_upload"] for r in rows), "total_formats": len(rows)})
    sys.exit(0 if ok else 1)


asyncio.run(main())
