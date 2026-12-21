"""Speed benchmark: how long metadata removal adds to an upload. Each file
is picked on a plain upload page with the default settings, and again with
"Remove metadata" off (the baseline), RUNS times each. Time runs from
handing the file to the page's picker to the page receiving it.
Writes reports/speed.json. Run: python tests/bench_speed.py"""
import os, sys
sys.path.insert(0, os.path.dirname(__file__))
from harness import *

FX = WORK / "fixtures"
RUNS = 5
INPUTS = [
    ("JPEG photo, 12 MP", FX / "big.jpg"), ("JPEG photo, small", FX / "forensic" / "photo.jpg"),
    ("PNG", FX / "forensic" / "graphic.png"), ("WebP", FX / "forensic" / "pic.webp"),
    ("PDF, 3 pages with a form", FX / "form.pdf"), ("Word", FX / "forensic" / "report.docx"),
    ("Excel", FX / "forensic" / "sheet.xlsx"), ("PowerPoint", FX / "forensic" / "deck.pptx"),
    ("MP4 video, 720p, 10 s", FX / "video720.mp4"), ("MP3", FX / "forensic" / "song.mp3"),
]


async def times(ctx, path):
    out = []
    for _ in range(RUNS):
        _, _, seconds = await upload(ctx, path)
        out.append(seconds * 1000)
    return out


async def main():
    rows = []
    async with async_playwright() as p:
        ctx = await launch(p)
        env = await environment(ctx)
        for label, path in INPUTS:
            await set_settings(ctx, {"offerZip": False, "removeMetadata": False})
            base = await times(ctx, path)
            await set_settings(ctx, {"offerZip": False})
            clean = await times(ctx, path)
            row = {"file": label, "bytes": path.stat().st_size, "runs": RUNS,
                   "baseline_ms": round(median(base), 1), "with_cleaning_ms": round(median(clean), 1),
                   "added_ms": round(median(clean) - median(base), 1)}
            rows.append(row)
            print(row)
        await ctx.close()
    write_report("speed", {"environment": env, "files": rows})


asyncio.run(main())
