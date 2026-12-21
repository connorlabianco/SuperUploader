"""Browser regression suite: one check per bug found by testing on real
sites. Writes reports/browser_regression.json.
Run: python tests/test_browser.py"""
import io, json, os, sys, zipfile
sys.path.insert(0, os.path.dirname(__file__))
from harness import *

results = []
BASICS = {"addanother.html": "Site with \"Add another file\" buttons gets all 3 files, photo cleaned",
          "addpicker.html": "Site that opens a new picker per file gets all 3 files, photo cleaned",
          "reset.html": "Site that clears its box after each file gets all 3 files, photo cleaned"}

def check(name, ok, detail=""):
    results.append({"check": name, "passed": bool(ok)})
    print(("PASS " if ok else "FAIL ") + name, detail if not ok else "", flush=True)

async def fresh(ctx, url):
    return await open_page(ctx, url)

async def main():
    async with async_playwright() as p:
        ctx = await launch(p)
        sw = ctx.service_workers[0]
        env = await environment(ctx)
        async def settings(s):
            await sw.evaluate(f"chrome.storage.sync.clear().then(() => chrome.storage.sync.set({json.dumps(s)}))"); await asyncio.sleep(0.4)

        await settings({"waitBetweenMs": 300})
        # 1. GitHub-style folder drop keeps structure and dotfiles
        pg = await fresh(ctx, "ghdrop.html")
        await cdp_drop(pg, 100, 100, [os.path.join(FIX / 'repo', ".gitignore"), os.path.join(FIX / 'repo', "manifest.json"), os.path.join(FIX / 'repo', "src")]); await asyncio.sleep(1.5)
        paths = sorted(await pg.evaluate("window.paths"))
        check("Folder dropped on a drop zone keeps its folder paths (GitHub style)", paths == ['.gitignore', 'manifest.json', 'src/app.js', 'src/photo.jpg', 'src/sub/util.js'], paths)
        # 2. Folder dropped on a plain upload box: left to the browser (no flattening)
        pg = await fresh(ctx, "multi.html"); b = await pg.locator("#f").bounding_box()
        await cdp_drop(pg, b["x"] + 5, b["y"] + 5, [os.path.join(FIX / 'repo', "src")]); await asyncio.sleep(1.5)
        got = [x["name"] for x in await log(pg)]
        check("Folder dropped on an upload box is not flattened", "app.js" not in got and "util.js" not in got, got)
        # 3. Zip on: folder dropped on an upload box becomes a zip with paths
        await settings({"waitBetweenMs": 300, "zipDroppedFolders": True})
        pg = await fresh(ctx, "multi.html"); b = await pg.locator("#f").bounding_box()
        await cdp_drop(pg, b["x"] + 5, b["y"] + 5, [os.path.join(FIX / 'repo', "src")]); await asyncio.sleep(2)
        l = await log(pg)
        names = sorted(zipfile.ZipFile(io.BytesIO(await get_file(pg, 0))).namelist()) if l and l[0]["name"].endswith(".zip") else [x["name"] for x in l]
        check("With \"Zip dropped folders\" on, a dropped folder becomes one zip with paths", names == ['src/app.js', 'src/photo.jpg', 'src/sub/util.js'], names)
        await settings({"waitBetweenMs": 300})
        # 4. Photo drop: one dragenter, one drop, cleaned
        pg = await fresh(ctx, "hover.html")
        await cdp_drop(pg, 100, 100, [os.path.join(FIX, "photo.jpg")]); await asyncio.sleep(1.5)
        st = await pg.evaluate("({e: window.enters, d: window.drops, h: window.hovering(), l: window.log})")
        check("Dropped photo is cleaned and delivered once; the hover state clears", st["e"] == 1 and st["d"] == 1 and st["l"][0]["size"] < 21429 and not st["h"], st)
        # 5. Refused file (locked PDF, blocked): hover cleared
        pg = await fresh(ctx, "hover.html")
        await cdp_drop(pg, 100, 100, [os.path.join(FIX, "locked.pdf")]); await asyncio.sleep(2)
        check("A refused drop still clears the drop zone's hover state", not await pg.evaluate("window.hovering()") and await pg.evaluate("window.log.length") == 0)
        # 5b. Entry-based drop zones (jQuery File Upload, Fine Uploader) get replayed files
        pg = await fresh(ctx, "entryzone.html")
        await cdp_drop(pg, 100, 100, [os.path.join(FIX, "photo.jpg"), os.path.join(FIX, "notes.txt")]); await asyncio.sleep(1.5)
        l = await log(pg)
        check("Drop zone that reads folder entries gets every file, photo cleaned", sorted((x["name"], x.get("size")) for x in l) == [("notes.txt", 5), ("photo.jpg", 21137)], l)
        # 5c. HEIC dropped: converted to JPG and delivered, not lost
        await settings({"waitBetweenMs": 300, "convertMode": "always"})
        pg = await fresh(ctx, "dropzone.html")
        await cdp_drop(pg, 100, 100, [os.path.join(FIX, "iphone.heic")]); await asyncio.sleep(4)
        l = [(x["name"], x["type"]) for x in await log(pg)]
        check("iPhone HEIC photo dropped on a JPG-only zone arrives as JPG", l == [("iphone.jpg", "image/jpeg")], l)
        # 5d. Zero-byte photo is delivered
        pg = await fresh(ctx, "multi.html")
        await pick(pg, "#f", ["zero.jpg"], wait=1.5)
        check("Empty file is delivered unchanged", [x["name"] for x in await log(pg)] == ["zero.jpg"])
        await settings({"waitBetweenMs": 300})
        # 6. File-handle drop zone gets the replayed photo
        pg = await fresh(ctx, "fsa.html")
        await cdp_drop(pg, 100, 100, [os.path.join(FIX, "photo.jpg")]); await asyncio.sleep(1.5)
        l = await log(pg)
        check("Drop zone using file system handles gets the cleaned photo", len(l) == 1 and l[0].get("size", 0) == 21137, l)
        # 7. Open shadow root: cleaned, input event once
        await settings({"waitBetweenMs": 300, "offerZip": False})
        pg = await fresh(ctx, "shadow.html")
        async with pg.expect_file_chooser() as fc:
            await pg.evaluate("document.getElementById('box').shadowRoot.getElementById('f').click()")
        await (await fc.value).set_files([os.path.join(FIX, "photo.jpg")]); await asyncio.sleep(1.5)
        st = await pg.evaluate("({n: window.inputEvents, l: window.log})")
        check("Upload box inside a shadow root: cleaned, change event fired once", st["n"] == 1 and len(st["l"]) == 1 and st["l"][0]["size"] == 21137, st)
        # 8. Resume section: second file never goes to Cover letter; cart never clicked
        pg = await fresh(ctx, "sections.html")
        await pick(pg, "#resume .up", ["notes.txt", "graphic.png"], wait=8)
        l = [(x["label"], x["name"]) for x in await log(pg)]
        check("One-by-one uploads stay within the right form section", l == [("resume", "notes.txt"), ("resume", "graphic.png")], l)
        check("An \"Add to cart\" button is never taken for \"Add another file\"", await pg.evaluate("window.cart") == 0)
        # 9. Single box next to "Add file to cart": cart untouched
        pg = await fresh(ctx, "cartonly.html")
        await pick(pg, "#f", ["notes.txt", "graphic.png"], wait=8)
        await pg.keyboard.press("Enter"); await asyncio.sleep(0.5)
        check("Single-file box next to a cart button gets one file", await pg.evaluate("window.cart") == 0 and len(await log(pg)) == 1)
        # 10. Replaced box (React key change): all files arrive
        pg = await fresh(ctx, "keyswap.html")
        await pick(pg, ".up", ["notes.txt", "graphic.png", "photo.jpg"], wait=9)
        l = [x["name"] for x in await log(pg)]
        check("Box the site replaces after each file still gets all 3 files", l == ["notes.txt", "graphic.png", "photo.jpg"], l)
        # 11. Disabled box: no more files pushed in
        pg = await fresh(ctx, "disabled.html")
        await pick(pg, "#f", ["notes.txt", "graphic.png"], wait=6)
        await pg.keyboard.press("Enter"); await asyncio.sleep(0.5)
        check("Disabled extra boxes are not filled", len(await log(pg)) == 1, [x["name"] for x in await log(pg)])
        # 12. Zip prompt: Enter keeps files separate
        await settings({"waitBetweenMs": 300})
        pg = await fresh(ctx, "multi.html")
        await pick(pg, "#f", ["notes.txt", "photo.jpg"], wait=1)
        await pg.keyboard.press("Enter"); await asyncio.sleep(1.5)
        check("Review list: Enter uploads the files separately", [x["name"] for x in await log(pg)] == ["notes.txt", "photo.jpg"])
        # 13. Explicitly picked Thumbs.db is kept
        await settings({"waitBetweenMs": 300, "offerZip": False})
        pg = await fresh(ctx, "multi.html")
        await pick(pg, "#f", ["notes.txt", "Thumbs.db"], wait=1.5)
        check("A system file picked on purpose is kept", sorted(x["name"] for x in await log(pg)) == ["Thumbs.db", "notes.txt"])
        # Basics: add-another, hidden picker, reset designs
        for page_name, sel in [("addanother.html", ".up"), ("addpicker.html", "#first"), ("reset.html", "#f")]:
            pg = await fresh(ctx, page_name)
            await pick(pg, sel, ["notes.txt", "photo.jpg", "graphic.png"], wait=8)
            l = await log(pg)
            check(BASICS[page_name], len(l) == 3 and l[1]["size"] == 21137, [(x["name"], x["size"]) for x in l])
        await ctx.close()
        await ctx.close()
    passed = sum(r["passed"] for r in results)
    print(f"\n{passed}/{len(results)} passed")
    write_report("browser_regression", {"environment": env, "passed": passed, "total": len(results), "checks": results})
    sys.exit(0 if passed == len(results) else 1)

asyncio.run(main())
