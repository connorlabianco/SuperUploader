"""Shared helpers for the browser tests.

Loads SuperUploader into Chromium with Playwright, serves the test pages in
tests/site, and picks or drops files the way a person would. Every suite
writes a JSON report to reports/, which scripts/make_readme.py turns into
the README's numbers.
"""
import asyncio, base64, functools, http.server, json, os, platform, shutil, socket, statistics, subprocess, tempfile, threading, time
from pathlib import Path
from playwright.async_api import async_playwright  # noqa: F401  (re-exported for the suites)

REPO = Path(__file__).resolve().parents[1]
TESTS = REPO / "tests"
FIX = TESTS / "fixtures"          # small fixtures, committed
WORK = TESTS / ".work"            # generated fixtures and outputs, not committed
REPORTS = REPO / "reports"
NOT_SHIPPED = {"tests", "reports", "scripts", "docs", ".git", ".github", "node_modules", "__pycache__"}


# --- The extension under test -------------------------------------------------

def extension_copy(name="ext", drop=()):
    """A copy of the extension that's already allowed on every site (a test
    browser can't click Chrome's "Allow" prompt). `drop` lists files to leave
    out, to test fallbacks."""
    dst = WORK / name
    shutil.rmtree(dst, ignore_errors=True)
    shutil.copytree(REPO, dst, ignore=lambda d, names: [n for n in names if Path(d) == REPO and n in NOT_SHIPPED])
    for rel in drop:
        (dst / rel).unlink()
    manifest = json.loads((dst / "manifest.json").read_text())
    manifest["host_permissions"] = ["*://*/*"]
    (dst / "manifest.json").write_text(json.dumps(manifest, indent=2))
    return dst


# --- Test web server ------------------------------------------------------------

def _free_port():
    s = socket.socket(); s.bind(("127.0.0.1", 0)); port = s.getsockname()[1]; s.close(); return port

PORT = _free_port()
BASE = f"http://localhost:{PORT}/site/"
WORK_URL = f"http://localhost:{PORT}/.work/"

class _Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a):
        pass

_server = http.server.ThreadingHTTPServer(("127.0.0.1", PORT), functools.partial(_Quiet, directory=str(TESTS)))
threading.Thread(target=_server.serve_forever, daemon=True).start()


# --- Browser ----------------------------------------------------------------------

async def launch(p, ext=None):
    ext = ext or extension_copy()
    ctx = await p.chromium.launch_persistent_context(
        tempfile.mkdtemp(), headless=True, channel="chromium",
        args=[f"--disable-extensions-except={ext}", f"--load-extension={ext}"])
    for _ in range(100):
        if ctx.service_workers:
            break
        await asyncio.sleep(0.1)
    return ctx

async def set_settings(ctx, settings):
    await ctx.service_workers[0].evaluate(
        "(s) => chrome.storage.sync.clear().then(() => chrome.storage.sync.set(s))", settings)
    await asyncio.sleep(0.3)

async def open_page(ctx, name):
    page = await ctx.new_page()
    await page.goto(BASE + name)
    return page

async def log(page):
    return await page.evaluate("window.log")

async def get_file(page, i):
    return base64.b64decode(await page.evaluate("(i) => window.fileB64(i)", i))

async def pick(page, selector, paths, wait=0.5):
    async with page.expect_file_chooser() as fc:
        await page.click(selector)
    # Bare names are fixtures in tests/fixtures.
    await (await fc.value).set_files([str(p if os.path.isabs(str(p)) else FIX / p) for p in paths])
    await asyncio.sleep(wait)

async def wait_for_log(page, n=1, timeout=15):
    end = time.monotonic() + timeout
    while time.monotonic() < end:
        got = await log(page)
        if len(got) >= n:
            return got
        await asyncio.sleep(0.1)
    return await log(page)

async def upload(ctx, path, page_name="multi.html", timeout=30):
    """Picks one file on a plain upload page. Returns (log entry, bytes,
    seconds from pick to delivery) or (None, None, None)."""
    page = await open_page(ctx, page_name)
    async with page.expect_file_chooser() as fc:
        await page.click("#f")
    chooser = await fc.value
    t0 = await page.evaluate("performance.now()")
    await chooser.set_files(str(path))
    got = await wait_for_log(page, 1, timeout)
    if not got:
        await page.close()
        return None, None, None
    data = await get_file(page, 0)
    seconds = (got[0]["t"] - t0) / 1000
    entry = dict(got[0], lastModified=await page.evaluate("window.blobs[0].lastModified"))
    await page.close()
    return entry, data, seconds

async def cdp_drop(page, x, y, paths):
    """A real drag and drop of files or folders from the computer."""
    cdp = await page.context.new_cdp_session(page)
    data = {"items": [], "files": [str(p) for p in paths], "dragOperationsMask": 1}
    for kind in ("dragEnter", "dragOver", "drop"):
        await cdp.send("Input.dispatchDragEvent", {"type": kind, "x": x, "y": y, "data": data})


# --- Reports ------------------------------------------------------------------------

def _cpu():
    try:
        for line in Path("/proc/cpuinfo").read_text().splitlines():
            if line.startswith("model name"):
                return line.split(":", 1)[1].strip()
    except OSError:
        pass
    return platform.processor() or platform.machine()

async def environment(ctx):
    page = await ctx.new_page()
    ua = await page.evaluate("navigator.userAgent")
    await page.close()
    chrome = next((part.split("/")[1] for part in ua.split() if part.startswith(("Chrome/", "HeadlessChrome/"))), "unknown")
    return {"chromium": chrome, "cpu": _cpu(), "cores": os.cpu_count(), "os": f"{platform.system()} {platform.release().split('-')[0]}"}

def write_report(name, data):
    REPORTS.mkdir(exist_ok=True)
    data = {"generated": time.strftime("%Y-%m-%d"), **data}
    (REPORTS / f"{name}.json").write_text(json.dumps(data, indent=2, ensure_ascii=False) + "\n")
    print(f"wrote reports/{name}.json")

def median(xs):
    return statistics.median(xs) if xs else None

def tool(*args, **kw):
    return subprocess.run(list(args), capture_output=True, **kw)
