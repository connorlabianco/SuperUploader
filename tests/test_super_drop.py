"""SuperUploader's own drop target and SuperUpload button, on a page that
behaves like Discord: a hidden file input behind a "+" button, a
full-window drop overlay, and drops only taken when the browser made them.
Writes reports/super_drop.json. Run: python tests/test_super_drop.py"""
import os, sys
sys.path.insert(0, os.path.dirname(__file__))
from harness import *

results = []

def check(name, ok, detail=""):
    results.append({"check": name, "passed": bool(ok)})
    print(("PASS " if ok else "FAIL ") + name, "" if ok else detail, flush=True)

PHOTO = FIX / "photo.jpg"
DOC = FIX / "doc.pdf"  # the resume and cover letter boxes take documents
TARGET = (640, 70)  # the drop target sits at the top center


async def drag(pg, start, end, paths, drop=True):
    """A real drag from the computer: enter at `start`, move to `end`, drop there."""
    cdp = await pg.context.new_cdp_session(pg)
    data = {"items": [], "files": [str(p) for p in paths], "dragOperationsMask": 1}
    await cdp.send("Input.dispatchDragEvent", {"type": "dragEnter", "x": start[0], "y": start[1], "data": data})
    await cdp.send("Input.dispatchDragEvent", {"type": "dragOver", "x": start[0], "y": start[1], "data": data})
    await asyncio.sleep(0.2)
    await cdp.send("Input.dispatchDragEvent", {"type": "dragOver", "x": end[0], "y": end[1], "data": data})
    if drop:
        await cdp.send("Input.dispatchDragEvent", {"type": "drop", "x": end[0], "y": end[1], "data": data})


async def at(pg, x, y):
    """Which element is on top at a point: 'superuploader' or the page's own."""
    return await pg.evaluate("([x, y]) => { const e = document.elementFromPoint(x, y); return e && e.localName; }", [x, y])


async def main():
    async with async_playwright() as p:
        ctx = await launch(p)
        env = await environment(ctx)
        await set_settings(ctx, {"offerZip": True})

        async def page(name="chatapp.html"):
            pg = await open_page(ctx, name)
            await pg.set_viewport_size({"width": 1280, "height": 800})
            await asyncio.sleep(2)  # the button appears after the page settles
            return pg

        # Why a new way in was needed: the old route replays the drop, and
        # this page (like Discord) ignores replayed drops.
        pg = await page()
        await drag(pg, (400, 400), (400, 400), [PHOTO])
        await asyncio.sleep(2)
        check("Old route: a photo dropped on the page itself is lost (the site ignores replayed drops)", len(await log(pg)) == 0)
        await pg.close()

        # Drop target appears while dragging, above the site's own overlay.
        pg = await page()
        await drag(pg, (400, 400), (400, 400), [PHOTO], drop=False)
        await asyncio.sleep(0.3)
        check("Drop target appears on top of the site's drop overlay while dragging",
              await at(pg, *TARGET) == "superuploader-drop" and await pg.evaluate("overlayShown()"))
        await asyncio.sleep(1.2)
        check("Drop target hides again when the drag stops", await at(pg, *TARGET) != "superuploader-drop")
        await pg.close()

        # Photo dropped on the target: cleaned, delivered through the site's input.
        pg = await open_page(ctx, "chatapp.html"); await pg.set_viewport_size({"width": 1280, "height": 800})
        await drag(pg, (400, 400), TARGET, [PHOTO])
        got = await wait_for_log(pg, 1, 10)
        check("Photo dropped on the target reaches the site through its upload box",
              len(got) == 1 and got[0]["label"] == "input", got)
        check("That photo arrives cleaned (smaller than the original)", got and got[0]["size"] < PHOTO.stat().st_size, got)
        check("The site's drop overlay closes afterwards", not await pg.evaluate("overlayShown()"))
        await pg.close()

        # Folder dropped on the target: read, review list, delivered.
        pg = await open_page(ctx, "chatapp.html"); await pg.set_viewport_size({"width": 1280, "height": 800})
        await drag(pg, (400, 400), TARGET, [FIX / "repo" / "src"])
        await asyncio.sleep(2)
        await pg.keyboard.press("Enter")  # review list: "Upload N files"
        got = await wait_for_log(pg, 3, 15)
        names = sorted(g["name"] for g in got)
        check("Folder dropped on the target: every file arrives (the site itself refuses folders)",
              names == ["app.js", "photo.jpg", "util.js"], names)
        await pg.close()

        # SuperUpload button.
        pg = await page()
        bx, by = 1280 - 70, 800 - 104
        check("SuperUpload button shows on a page with an upload box", await at(pg, bx, by) == "superuploader-drop")
        choosers = asyncio.Queue()
        pg.on("filechooser", choosers.put_nowait)  # turn on chooser capture well before the click
        await asyncio.sleep(0.5)
        await pg.mouse.click(bx, by)
        await asyncio.sleep(0.3)
        await pg.mouse.click(bx - 60, by - 129)  # "Choose files"
        chooser = await asyncio.wait_for(choosers.get(), 10)
        await chooser.set_files([str(PHOTO), str(FIX / "notes.txt")])
        await asyncio.sleep(1.5)
        await pg.keyboard.press("Enter")  # review list
        got = await wait_for_log(pg, 2, 10)
        check("Button: Choose files sends both files through the site's upload box",
              sorted(g["name"] for g in got) == ["notes.txt", "photo.jpg"] and all(g["label"] == "input" for g in got), got)
        await pg.close()

        pg = await page()
        choosers = asyncio.Queue()
        pg.on("filechooser", choosers.put_nowait)
        await asyncio.sleep(0.5)
        await pg.mouse.click(bx, by)
        await asyncio.sleep(0.3)
        await pg.mouse.click(bx - 60, by - 95)  # "Choose a folder"
        chooser = await asyncio.wait_for(choosers.get(), 10)
        await chooser.set_files(str(FIX / "repo" / "src"))
        await asyncio.sleep(1.5)
        await pg.keyboard.press("Enter")  # review list
        got = await wait_for_log(pg, 3, 15)
        check("Button: Choose a folder sends every file in it",
              sorted(g["name"] for g in got) == ["app.js", "photo.jpg", "util.js"], got)
        await pg.close()

        pg = await page("dropzone.html")
        has_input = await pg.evaluate("!!document.querySelector('input[type=file]')")
        check("No SuperUpload button on a page without an upload box",
              has_input or await at(pg, bx, by) != "superuploader-drop")
        await pg.close()

        # A page with three upload boxes: each gets its own target, named
        # the way the page names it, and the button asks which box.
        async def multi():
            pg = await open_page(ctx, "multibox.html")
            await pg.set_viewport_size({"width": 1280, "height": 800})
            await asyncio.sleep(2)
            return pg

        BOXES = {"resume": (463, 121), "cover": (640, 239), "portfolio": (640, 365)}
        MAIN_BOTTOM = (640, 738)  # the main target moves down when a box's target is at the top

        for box in ("cover", "portfolio"):
            pg = await multi()
            await drag(pg, (1100, 600), BOXES[box], [DOC])
            got = await wait_for_log(pg, 1, 10)
            check(f"Three boxes: a file dropped on the {box} box's target goes to that box",
                  [g["label"] for g in got] == [box], got)
            await pg.close()

        pg = await multi()
        await drag(pg, (1100, 600), MAIN_BOTTOM, [DOC])
        await asyncio.sleep(1)
        await pg.keyboard.press("ArrowDown")  # list: Portfolio samples (used last), Resume, Cover letter
        await pg.keyboard.press("Enter")
        got = await wait_for_log(pg, 1, 10)
        check("Three boxes: dropped on the main target, a list asks which box, and the one chosen gets the file",
              [g["label"] for g in got] == ["resume"], got)
        await pg.close()

        async def pill_pick(pg, files):
            choosers = asyncio.Queue()
            pg.on("filechooser", choosers.put_nowait)
            await asyncio.sleep(0.5)
            await pg.mouse.click(bx, by)
            await asyncio.sleep(0.3)
            await pg.mouse.click(bx - 60, by - 129)  # "Choose files"
            await (await asyncio.wait_for(choosers.get(), 10)).set_files([str(f) for f in files])
            await asyncio.sleep(1)

        pg = await multi()
        await pill_pick(pg, [DOC])
        await pg.keyboard.press("Enter")  # first in the list: the box used last
        got = await wait_for_log(pg, 1, 10)
        check("Button: the box used last on this page is listed first",
              [g["label"] for g in got] == ["resume"], got)
        await pg.close()

        pg = await multi()
        await pill_pick(pg, [PHOTO, FIX / "notes.txt"])
        await pg.keyboard.press("ArrowUp")    # wraps to Cancel
        await pg.keyboard.press("ArrowUp")    # Pick on the page
        await pg.keyboard.press("Enter")
        await asyncio.sleep(0.3)
        await pg.mouse.move(640, 380)
        await pg.mouse.click(640, 380)        # the Portfolio section
        await asyncio.sleep(1.5)
        await pg.keyboard.press("Enter")      # review list
        got = await wait_for_log(pg, 2, 10)
        check("Button: Pick on the page sends the files to the box clicked",
              sorted(g["label"] for g in got) == ["portfolio", "portfolio"], got)
        await pg.close()

        pg = await multi()
        await pill_pick(pg, [PHOTO])
        await pg.keyboard.press("Escape")
        await asyncio.sleep(1.5)
        check("Button: Esc on the list uploads nothing", len(await log(pg)) == 0)
        await pg.close()

        await set_settings(ctx, {"offerZip": True, "dropTarget": False, "showPill": False})
        pg = await page()
        await drag(pg, (400, 400), (400, 400), [PHOTO], drop=False)
        await asyncio.sleep(0.3)
        check("Both can be turned off in settings",
              await at(pg, *TARGET) != "superuploader-drop" and await at(pg, bx, by) != "superuploader-drop")
        await pg.close()
        await ctx.close()

    passed = sum(r["passed"] for r in results)
    print(f"\n{passed}/{len(results)} passed")
    write_report("super_drop", {"environment": env, "passed": passed, "total": len(results), "checks": results})
    sys.exit(0 if passed == len(results) else 1)


asyncio.run(main())
