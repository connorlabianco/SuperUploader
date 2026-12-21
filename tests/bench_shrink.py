"""Shrinking benchmark. A 12-megapixel photo goes to a page that says
"Max file size: 200 KB", with the shipped MozJPEG encoder and with the
browser's own encoder (the fallback, forced by leaving out the MozJPEG
file). Both must fit the limit; what differs is how much resolution and
quality survives. PSNR compares the result with the original scaled to the
same size. Also: a transparent PNG, and a 10-second 720p video on a page
that says 1 MB. Time runs from accepting the prompt to the upload.
Writes reports/shrink.json. Run: python tests/bench_shrink.py"""
import io, json, os, sys
import numpy as np
from PIL import Image
sys.path.insert(0, os.path.dirname(__file__))
from harness import *

FX = WORK / "fixtures"
RUNS = 3


def psnr(original, result):
    ref = np.asarray(Image.open(original).convert("RGB").resize(result.size, Image.LANCZOS), np.float64)
    out = np.asarray(result.convert("RGB"), np.float64)
    return 10 * np.log10(255 ** 2 / np.mean((ref - out) ** 2))


async def shrink_once(ctx, page_name, path, timeout=180):
    page = await open_page(ctx, page_name)
    async with page.expect_file_chooser() as fc:
        await page.click("#f")
    await (await fc.value).set_files(str(path))
    await page.wait_for_function("document.querySelector('superuploader-ui')", timeout=15000)
    await asyncio.sleep(0.3)
    t0 = await page.evaluate("performance.now()")
    await page.keyboard.press("Enter")  # "Shrink" is the first, focused button
    got = await wait_for_log(page, 1, timeout)
    data = await get_file(page, 0)
    seconds = (got[0]["t"] - t0) / 1000
    await page.close()
    return got[0], data, seconds


async def photo_runs(ext):
    rows = []
    async with async_playwright() as p:
        ctx = await launch(p, ext)
        env = await environment(ctx)
        await set_settings(ctx, {"offerZip": False})
        for _ in range(RUNS):
            entry, data, seconds = await shrink_once(ctx, "limits.html", FX / "big.jpg")
            im = Image.open(io.BytesIO(data))
            rows.append({"bytes": len(data), "width": im.width, "height": im.height, "psnr": psnr(FX / "big.jpg", im), "seconds": seconds})
        await ctx.close()
    return env, rows


def summarize(rows):
    return {"bytes": int(median([r["bytes"] for r in rows])), "width": rows[0]["width"], "height": rows[0]["height"],
            "megapixels": round(rows[0]["width"] * rows[0]["height"] / 1e6, 2), "psnr_db": round(median([r["psnr"] for r in rows]), 2),
            "seconds_median": round(median([r["seconds"] for r in rows]), 2), "runs": len(rows)}


async def main():
    big = Image.open(FX / "big.jpg")
    env, moz = await photo_runs(extension_copy("ext"))
    _, canvas = await photo_runs(extension_copy("ext_no_mozjpeg", drop=["lib/mozjpeg_enc.wasm"]))
    photo = {"input": {"bytes": (FX / "big.jpg").stat().st_size, "width": big.width, "height": big.height}, "limit_bytes": 200_000,
             "mozjpeg": summarize(moz), "browser_encoder": summarize(canvas)}
    print("photo:", json.dumps(photo, indent=1))

    async with async_playwright() as p:
        ctx = await launch(p)
        await set_settings(ctx, {"offerZip": False})
        entry, data, seconds = await shrink_once(ctx, "limitany.html", FX / "alpha.png")
        im = Image.open(io.BytesIO(data))
        alpha = {"input_bytes": (FX / "alpha.png").stat().st_size, "limit_bytes": 200_000, "bytes": len(data),
                 "type": entry["type"], "width": im.width, "height": im.height,
                 "input_width": 1800, "input_height": 1800, "transparency_kept": im.mode in ("RGBA", "LA") and im.getchannel("A").getextrema()[0] == 0,
                 "seconds": round(seconds, 2)}
        print("transparent:", alpha)

        await set_settings(ctx, {"offerZip": False, "shrinkVideo": True})
        entry, data, seconds = await shrink_once(ctx, "videolimit.html", FX / "big.webm", timeout=600)
        (WORK / "shrunk_video.mp4").write_bytes(data)
        probe = json.loads(tool("ffprobe", "-v", "error", "-show_entries", "stream=codec_name,width,height:format=duration",
                                "-of", "json", str(WORK / "shrunk_video.mp4"), text=True).stdout)
        inprobe = json.loads(tool("ffprobe", "-v", "error", "-show_entries", "stream=width,height:format=duration", "-of", "json", str(FX / "big.webm"), text=True).stdout)
        v = next(s for s in probe["streams"] if "width" in s)
        vin = next(s for s in inprobe["streams"] if "width" in s)
        video = {"input": {"bytes": (FX / "big.webm").stat().st_size, "width": vin["width"], "height": vin["height"],
                           "seconds_long": round(float(inprobe["format"]["duration"]), 1)},
                 "limit_bytes": 1_000_000, "bytes": len(data), "type": entry["type"], "codec": v["codec_name"],
                 "width": v["width"], "height": v["height"], "seconds_long": round(float(probe["format"]["duration"]), 1),
                 "seconds": round(seconds, 1)}
        print("video:", video)
        await ctx.close()
    write_report("shrink", {"environment": env, "photo": photo, "transparent_png": alpha, "video": video})


asyncio.run(main())
