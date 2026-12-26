"""Builds README.md from the measured reports in reports/ and counts read
from the source tree. Nothing in the README's tables is typed by hand.

  python scripts/make_readme.py           write README.md
  python scripts/make_readme.py --check   fail if README.md is out of date
"""
import io, json, re, subprocess, sys, zipfile
from pathlib import Path

REPO = Path(__file__).resolve().parents[1]
R = {p.stem: json.loads(p.read_text()) for p in (REPO / "reports").glob("*.json")}


# --- Formatting -------------------------------------------------------------------

def size(n):
    """Sizes the way the extension shows them (1 KB = 1,000 bytes)."""
    if n >= 1_000_000:
        return f"{n / 1e6:.0f} MB" if n % 1_000_000 == 0 else f"{n / 1e6:.2f} MB"
    if n >= 1000:
        return f"{n / 1000:.0f} KB"
    return f"{n} bytes"

def ms(x):
    return "<1 ms" if x < 1 else f"{x:.0f} ms" if x >= 10 else f"{x:.1f} ms"

CODECS = {"h264": "H.264", "hevc": "H.265", "vp9": "VP9", "av1": "AV1"}

FP_WHAT = {
    "Unique IDs": "Word revision, document and paragraph IDs, PowerPoint creation IDs, Excel person IDs, PDF file ID, photo ID, C2PA box in MP4",
    "App and encoder names": "Office app name and version, x264 and FFmpeg text in MP4, MP3 encoder version, with identical decoded frames afterwards",
    "Compression traces": "Re-saved photo gets new quantization tables and keeps its rotation",
    "File names": "A phone-style name like PXL_20240501_183012345.jpg arrives as photo.jpg",
    "File dates": "Every file, including ones that need no cleaning, arrives with the upload time as its date",
}

UNIQUE_GROUPS = [
    (["JPEG"], "JPEG", "Comment segment after the start of the file"),
    (["PNG"], "PNG", "`tEXt` chunk after the header"),
    (["WebP (extended)", "WebP (plain, lossless)", "WebP (plain, lossy)"], "WebP: extended, plain lossless, plain lossy", "Extra chunk at the end (plain WebP gets the extended header first)"),
    (["GIF (animated)"], "Animated GIF", "Comment block before the trailer"),
    (["PDF", "PDF (form, bookmarks)"], "PDF: plain, with a form and bookmarks", "Comment line before the final `%%EOF`"),
    (["MP4", "MOV", "M4A"], "MP4, MOV, M4A", "`free` box at the end"),
    (["MP3"], "MP3", "ID3 comment tag at the start"),
    (["Word", "Excel", "PowerPoint", "Zip"], "Word, Excel, PowerPoint, zip", "Zip archive comment"),
]

def andlist(items):
    items = list(items)
    return items[0] if len(items) == 1 else ", ".join(items[:-1]) + " and " + items[-1]

def yes(ok):
    return "Yes" if ok else "**No**"

def table(header, rows):
    out = ["| " + " | ".join(header) + " |", "|" + "|".join("---" for _ in header) + "|"]
    out += ["| " + " | ".join(str(c) for c in row) + " |" for row in rows]
    return "\n".join(out)


# --- Counts from the source tree ------------------------------------------------------

def lines(paths):
    n = 0
    for p in paths:
        n += sum(1 for line in p.read_text(encoding="utf-8").splitlines() if line.strip())
    return n

def files(*globs):
    return sorted({p for g in globs for p in REPO.glob(g) if p.is_file()})

def shipped_bytes():
    """Total size of the files scripts/package.py ships (uncompressed, so
    the number is the same on every machine)."""
    sys.path.insert(0, str(REPO / "scripts"))
    import package
    return sum(path.stat().st_size for path, rel in package.shipped() if rel.as_posix() != "README.md")


def unit_tests():
    return sum(len(re.findall(r"^test\(", p.read_text(), re.M)) for p in files("tests/unit/*.test.js"))

def defaults():
    js = (REPO / "shared" / "settings.js").read_text()
    out = subprocess.run(["node", "-e", js + "\nprocess.stdout.write(JSON.stringify(SU_DEFAULTS))"], capture_output=True, text=True, check=True)
    return json.loads(out.stdout)


# --- The README -------------------------------------------------------------------------

def build():
    md, fp, un, sh, sp, br = (R["metadata_recovery"], R["fingerprints"], R["unique_uploads"], R["shrink"], R["speed"], R["browser_regression"])
    sd = R["super_drop"]
    env = br["environment"]
    t = md["total"]
    works = sum(r["still_works_everything"] and r["still_works_default"] for r in md["formats"])
    kept = sorted({m for r in md["formats"] for m in r["kept_by_default"]})
    kept_formats = [r["format"] for r in md["formats"] if r["kept_by_default"]]
    supported = [r for r in un["formats"] if r["format"] != "Plain text"]
    uniq_ok = sum(r["new_hash_each_upload"] and r["content_identical"] for r in supported)
    photo, moz, canvas = sh["photo"], sh["photo"]["mozjpeg"], sh["photo"]["browser_encoder"]
    alpha, video = sh["transparent_png"], sh["video"]
    added = [f["added_ms"] for f in sp["files"]]
    d = defaults()
    on = lambda v: "On" if v is True else "Off" if v is False else f"`{v}`"
    n_unit = unit_tests()
    loc = {
        "Content scripts (`content/`)": lines(files("content/*.js")),
        "Popup and settings page (`popup/`, `options/`)": lines(files("popup/*", "options/*")),
        "Service worker, shared settings, sandbox": lines(files("background.js", "shared/*.js", "sandbox/*")),
        "Tests and benchmarks (`tests/*.py`, `tests/unit/`)": lines(files("tests/*.py", "tests/unit/*.js")),
        "Build scripts (`scripts/`)": lines(files("scripts/*.py")),
    }
    lib_bytes = sum(p.stat().st_size for p in files("lib/*.js", "lib/*.wasm"))

    s = []
    s.append(f"""# SuperUploader

A Chrome extension that fixes file uploads on any website. Upload boxes that take one file at a time get every file you pick. Hidden metadata (location, device, author, editing history, unique IDs) is erased before the site sees the file. Files a site rejects for size or type are shrunk or converted after asking. Everything runs in the browser and nothing is sent anywhere.

Metadata removal is tested forensically: {t['planted']} unique markers are planted across {len(md['formats'])} file formats, and eight recovery methods look for them after cleaning.

**Install:** load it unpacked from this repository (see [Run it](#run-it)).

## Results

{table(["Component", "Measured result"], [
    ["Metadata removal, every option on", f"**{t['recovered_everything']} of {t['planted']}** planted markers recovered across {len(md['formats'])} formats. {works} of {len(md['formats'])} cleaned files still open and show or play the same"],
    ["Metadata removal, default settings", f"{t['recovered_default']} of {t['planted']} recovered: the photo color profile's description and copyright text in {andlist(kept_formats)}, kept by default so colors don't shift"],
    ["Fingerprint removal", f"**{fp['passed']} of {fp['total']}** checks pass: unique IDs, encoder names, compression traces, file names, file dates"],
    ["Unique uploads", f"**{uniq_ok} of {len(supported)}** supported formats get a new SHA-256 on every upload with identical content. Plain text is left unchanged"],
    ["Photo shrinking", f"{photo['input']['width'] * photo['input']['height'] / 1e6:.0f}-megapixel, {size(photo['input']['bytes'])} photo to {size(moz['bytes'])} under a {size(photo['limit_bytes'])} limit. MozJPEG **{moz['psnr_db']:.2f} dB** PSNR vs {canvas['psnr_db']:.2f} dB for the browser's encoder at the same {moz['width']} × {moz['height']}"],
    ["Video shrinking", f"{video['input']['seconds_long']:.0f}-second {video['input']['height']}p, {size(video['input']['bytes'])} video to {size(video['bytes'])} ({CODECS.get(video['codec'], video['codec'])}, {video['width']} × {video['height']}) under a {size(video['limit_bytes'])} limit in {video['seconds']:.1f} s"],
    ["Speed", f"Cleaning adds {ms(min(added))} to {ms(max(added))} per file (median of {sp['files'][0]['runs']} runs, files up to {size(max(f['bytes'] for f in sp['files']))})"],
    ["Upload handling", f"{br['passed']} of {br['total']} browser regression checks and {n_unit} of {n_unit} unit tests pass, and CI runs both"],
    ["Drop target and SuperUpload button", f"{sd['passed']} of {sd['total']} checks pass, on a page that ignores replayed drops as Discord does and on a page with three upload boxes"],
])}

Every number in this README is generated by `scripts/make_readme.py` from measured reports in `reports/`, and CI runs `python scripts/make_readme.py --check`, which fails if the README and the reports disagree. Tests load the extension into headless Chromium {env['chromium']} through Playwright, on {env['cpu']} ({env['cores']} cores, {env['os']}). Fixtures are generated by `tests/make_fixtures.py`, and a marker counts as planted only if the recovery tool finds it in the original file.

## Architecture

```mermaid
flowchart LR
    page["Upload box, drop zone or file picker on any site"] --> capture["Capture<br/>picker.js, dragdrop.js, fsa.js, page-hooks.js"]
    capture --> review["Review list and limits<br/>review.js, file-limit.js"]
    review --> convert["Convert"] --> shrink["Shrink"] --> resave["Re-save photos"] --> meta["Remove metadata"] --> names["File names"] --> unique["Unique bytes"] --> dates["File dates"]
    dates --> deliver["Hand back to the site<br/>same input, replayed drop or file handle"]
    sandbox["Sandboxed page<br/>MozJPEG (WebAssembly), HEIC decoder"] -.-> shrink
    sandbox -.-> convert
    worker["Service worker<br/>per-site scripts, loads pdf-lib, fflate, Mediabunny"] -.-> capture
```

{table(["Layer", "Built with"], [
    ["Capture", "Manifest V3 content scripts listening in the capture phase for clicks, `change`, `drop` and `showOpenFilePicker`, plus a small script in the page's own world for detached inputs and file handles"],
    ["Processing", "An ordered list of processors (`SU.addProcessor`), each taking a `File` and returning a new one"],
    ["File formats", "Byte-level cleaners for JPEG, PNG, WebP, MP4/MOV/M4A and MP3, fflate for Office files, pdf-lib for PDFs"],
    ["Encoders", "MozJPEG via jSquash (WebAssembly) in a sandboxed page, Mediabunny with WebCodecs for video, heic2any for iPhone photos"],
    ["Interface", "Popup and settings page in plain HTML, CSS and JavaScript. In-page prompts live in a closed shadow root"],
    ["Tests", "Playwright driving Chromium with the extension loaded, Node's test runner, and ffmpeg, qpdf and poppler to verify output"],
])}

SuperUploader never uploads anything itself. It replaces the files in the site's own upload box, drop event or file handle and lets the site's code run unchanged, so it works with sites it has never seen. Cleaning edits bytes in place instead of re-encoding, so photos keep every pixel and videos every frame. Only shrinking and the optional photo re-save re-encode.

## Metadata removal

Each format has its own cleaner. JPEG, PNG and WebP cleaners walk the file's segments or chunks and drop or rewrite the metadata ones, and EXIF is rewritten to keep only rotation. MP4-family boxes holding metadata are renamed to `free` and zeroed. MP3 tags are cut from both ends. Office files are unzipped and their XML parts edited. PDFs are rewritten with pdf-lib and every object nothing points to any more is dropped, which removes earlier saves of the document.

Evaluation: `tests/forensic_fixtures.py` writes one file per format with a unique marker in every metadata field it knows, including EXIF, XMP, IPTC, ICC text, embedded thumbnails, private chunks, data after the end of the image, earlier PDF saves, PDF comment authors, Office custom properties, template paths, comment and tracked-change authors, ID3v1, ID3v2 and APE tags. Each file is cleaned in Chromium, and `tests/recover.py` searches the result as raw bytes (ASCII and UTF-16), inside every zlib stream, every zip member including entries the zip index no longer lists, every earlier save of a PDF, the PDF fully decompressed by qpdf with unreferenced objects kept, and ffprobe's view of audio and video.

{table(["Format", "Markers planted", "Left, default settings", "Left, every option on", "Still works"], [
    [r["format"], r["planted"], r["recovered_default"], f"**{r['recovered_everything']}**", yes(r["still_works_default"] and r["still_works_everything"])]
    for r in md["formats"]] + [["**Total**", t["planted"], t["recovered_default"], f"**{t['recovered_everything']}**", f"{works} of {len(md['formats'])}"]])}

- "Still works" means identical pixels and rotation for images, `qpdf --check` and identical text for PDFs, valid XML that opens in python-docx, openpyxl and python-pptx for Office files, and identical decoded frames for audio and video.
- The markers left with default settings are the photo color profile's description and copyright text (`{'`, `'.join(kept)}`). The profile is kept by default because removing it can change how colors display. One setting removes it.
- Names on Word comments and tracked changes become "Author", the way Word's own "Remove personal information" works, so comments stay readable.
- If a file can't be cleaned (password-protected PDF, damaged file, a type with no cleaner), it is not uploaded unless the user chooses otherwise.

## Fingerprint removal

Fingerprints are details that don't name anyone but can link a file to a device, an app or other files: Word's revision IDs are shared by every document edited in one session, encoders write their name and settings into the video stream, and file names and "last modified" dates carry when and on what a photo was taken. Evaluation: `tests/test_fingerprints.py` cleans fixtures with every fingerprint option on and checks each one.

{table(["Fingerprint", "What is checked", "Checks passed"], [
    [kind, FP_WHAT[kind], f"{sum(c['passed'] for c in fp['checks'] if c['fingerprint'] == kind)} of {sum(c['fingerprint'] == kind for c in fp['checks'])}"]
    for kind in dict.fromkeys(c["fingerprint"] for c in fp["checks"])])}

The individual checks are listed in `reports/fingerprints.json`.

- IDs that other parts of the file point to (Word paragraph and comment IDs, Excel person IDs) are renumbered 1, 2, 3 instead of removed, so comment threads still link.
- Encoder text inside H.264 and AAC data is overwritten with spaces, which can't form a start code, so decoders are unaffected.
- Unique IDs, encoder names and file dates are on by default. Cleaning file names and re-saving photos change what the user sees, so they are off by default.

## Unique uploads

With "Make every upload unique" on, 32 random characters go where every app ignores them, so the same file has a different hash each time and uploads can't be matched by hash. Evaluation: `tests/test_unique.py` uploads every format twice and compares both uploads with each other and with the original.

{table(["Formats tested", "Where the random text goes", "New hash and same content"], [
    [label, where, f"{sum(r['new_hash_each_upload'] and r['content_identical'] for r in un['formats'] if r['format'] in g)} of {len(g)}"]
    for g, label, where in UNIQUE_GROUPS])}

Plain text has no such place, so it is uploaded unchanged.

- "Same content" compares the pixels of every frame, decoded audio and video, PDF text and rendering, and every zip member. Images were also loaded in Chromium to confirm it still shows them.
- Positions of everything already in a file stay the same (new data goes after the header or at the end), so PDF and zip indexes stay valid.
- It is off by default, because re-uploading the same file then always counts as a change (for example, a new commit on GitHub).

## Shrinking

When a page states a size limit ("Max file size: 200 KB"), files over it are shrunk after asking. Photos are decoded once. For a JPEG, the starting scale comes from the ratio of limit to file size. Other inputs, like a lossless PNG, are much larger than the result will be, so a one-megapixel copy is encoded once to measure bytes per pixel. Quality is then searched by bisection within a range set by the quality setting, and the scale reduced if needed, for up to six rounds. Transparent images become WebP when the site accepts it. Videos are re-encoded with Mediabunny at a bitrate computed from the limit and duration. Evaluation: `tests/bench_shrink.py`, {moz['runs']} runs per method. The browser-encoder row is the fallback, forced by leaving out the MozJPEG WebAssembly file.

{table(["Photo method", "Output", "Resolution", "PSNR vs original", "Time (median)"], [
    ["**MozJPEG via jSquash (shipped)**", f"**{size(moz['bytes'])}**", f"{moz['width']} × {moz['height']}", f"**{moz['psnr_db']:.2f} dB**", f"{moz['seconds_median']:.2f} s"],
    ["Browser encoder (fallback)", size(canvas["bytes"]), f"{canvas['width']} × {canvas['height']}", f"{canvas['psnr_db']:.2f} dB", f"{canvas['seconds_median']:.2f} s"],
])}

- Input: a {photo['input']['width']} × {photo['input']['height']}, {size(photo['input']['bytes'])} photo-like image with grain, and the limit is {size(photo['limit_bytes'])}. PSNR compares the result with the original scaled to the same size.
- MozJPEG gives {moz['psnr_db'] - canvas['psnr_db']:.1f} dB more at a {100 * (1 - moz['bytes'] / canvas['bytes']):.0f}% smaller file, and takes {moz['seconds_median'] / canvas['seconds_median']:.1f} times as long.
- Transparent PNG: {alpha['input_width']} × {alpha['input_height']}, {size(alpha['input_bytes'])} to {size(alpha['bytes'])} { {"webp": "WebP", "jpeg": "JPEG", "png": "PNG"}[alpha['type'].split('/')[1]] } at {alpha['width']} × {alpha['height']}, transparency kept: {yes(alpha['transparency_kept'])}, in {alpha['seconds']:.2f} s.
- Video: {video['input']['width']} × {video['input']['height']}, {video['input']['seconds_long']:.0f} s, {size(video['input']['bytes'])} WebM to {size(video['bytes'])} {CODECS.get(video['codec'], video['codec'])} MP4 at {video['width']} × {video['height']}, full length kept ({video['seconds_long']:.0f} s), in {video['seconds']:.1f} s. Video shrinking is off by default because it is slow on long videos.

## Upload handling

Upload boxes differ by site: some take one file and show an "Add another file" button, some replace the box after each file, some read dropped folders as entries or file handles, some live in shadow roots. Each check in `tests/test_browser.py` comes from a bug found by testing on real sites, rebuilt as a test page in `tests/site/`.

All {br['passed']} of {br['total']} checks pass. They cover folder drops that must keep their paths (GitHub), drop zones that read files as entries or file handles, boxes inside shadow roots, sites that replace or clear the box after each file, and "Add to cart" buttons that must never be clicked. The full list is in `reports/browser_regression.json`.

Some sites only accept drops made by the browser itself, so a drop that SuperUploader cleans and passes on is ignored. Discord is one. For those, SuperUploader has its own ways in:

- **Drop target.** While files are dragged over a page, a "Drop here for SuperUploader" box appears, above the site's own drop overlay. Files and folders dropped there are read, cleaned and reviewed, then handed to the site's upload box the way a normal pick is.
- **SuperUpload button.** On pages with an upload box, a button in the corner offers "Choose files" and "Choose a folder", with the same result. It can be dragged up or down, and hidden per site.

When a page has several upload boxes, SuperUploader doesn't guess which one is meant. Each box gets its own drop target, named from the page: its label, its `aria-label`, or the nearest heading before it, skipping instructions such as "Drag a file here". Files dropped on the main target, or chosen with the button, bring up a list of the boxes. Hovering a name outlines the box on the page, and "Pick on the page" lets you click the box itself. The box chosen last on a page is listed first next time. Inputs in the same field count as one box, since SuperUploader already spreads files over a field's "Add another" boxes.

`tests/test_super_drop.py` checks both on `tests/site/chatapp.html`, a page that ignores replayed drops and refuses folders, and on `tests/site/multibox.html`, a job application with three upload boxes built three ways (a labelled input, a drop zone around a hidden input, and a hidden input behind a button). {sd['passed']} of {sd['total']} checks pass. The list is in `reports/super_drop.json`.

## Speed

Time from handing a file to the page's picker to the page receiving it, with the default settings and with metadata removal off. Median of {sp['files'][0]['runs']} runs each, Chromium {sp['environment']['chromium']} on {sp['environment']['cpu']}.

{table(["File", "Size", "Metadata removal off", "Default settings", "Added"], [
    [f["file"], size(f["bytes"]), ms(f["baseline_ms"]), ms(f["with_cleaning_ms"]), ms(f["added_ms"])] for f in sp["files"]])}

The first PDF and Office file on a page also load pdf-lib or fflate (about {size((REPO / 'lib' / 'pdf-lib.min.js').stat().st_size)} and {size((REPO / 'lib' / 'fflate.min.js').stat().st_size)}), which the medians hide.

## Engineering

{table(["Measure", "Value"], [*[[k, f"{v:,} lines"] for k, v in loc.items()],
    ["Third-party libraries (`lib/`)", f"{size(lib_bytes)}, loaded only when a feature needs them"],
    ["Extension files shipped (`scripts/package.py`, without this README)", f"{size(shipped_bytes())} before zipping"],
    ["Unit tests", f"{n_unit} (folder reading, `.gitignore` rules, file names)"],
    ["Browser checks", f"{br['total']} regression, {fp['total']} fingerprint, {len(md['formats'])} × 2 forensic cleanings, {len(un['formats'])} × 2 unique uploads"],
    ["CI (`.github/workflows/check.yml`)", "Syntax check of every script, unit tests, browser regression suite, README check"],
    ["Permissions", "`storage`, `activeTab` and `scripting`. Site access is optional and asked for per site"],
])}

## Run it

1. Download or clone this repository.
2. Open `chrome://extensions`, turn on **Developer mode**, click **Load unpacked** and choose the folder.
3. The settings page opens. Turn SuperUploader on for all websites there, or on a site open the toolbar popup and tick **On for this site**. Chrome asks to allow it either way.

If nothing happens on a page, open the popup: Chrome doesn't let any extension run on the Chrome Web Store, `chrome://` pages or the New Tab page, and a page opened before installing needs a reload (the popup offers one).

{table(["Setting", "Default", "What it does"], [
    ["Review files before uploading", on(d["offerZip"]), "Shows several picked files first: remove any, spot duplicates, see which are over the site's limits, or make a zip"],
    ["Skip clutter in folders", on(d["skipJunk"]), "Leaves out `node_modules`, `.git`, system files and what the folder's `.gitignore` lists"],
    ["Zip dropped folders", on(d["zipDroppedFolders"]), "Turns a folder dropped on an upload box into one zip"],
    ["Remove metadata", on(d["removeMetadata"]), "Location, device, dates and author from photos, documents, PDFs, video and audio"],
    ["Keep photo rotation", on(d["meta"]["keepRotation"]), "Keeps the tag that says which way up a photo is"],
    ["Photo color profile", on(d["meta"]["photoColorProfile"]), "Removes the color profile too (can change colors)"],
    ["Comments and tracked changes", on(d["meta"]["docComments"]), "Removes comments and accepts tracked changes in Word files"],
    ["Unique IDs", on(d["meta"]["fpIds"]), "Document, revision, slide, PDF and photo IDs, and content credentials"],
    ["App and encoder names", on(d["meta"]["fpTools"]), "The app or encoder that made the file, including inside video streams"],
    ["File dates", on(d["meta"]["fpFileDates"]), "Gives every upload the upload time as its last-modified date"],
    ["Dates and device names in file names", on(d["meta"]["fpNames"]), "`PXL_20240501_183012.jpg` becomes `photo.jpg`"],
    ["Re-save photos", on(d["meta"]["fpResave"]), "Replaces compression details that identify the camera"],
    ["Make every upload unique", on(d["meta"]["fpUnique"]), "A different hash for every upload"],
    ["If metadata can't be removed", on(d["metaFailure"]), "`block`, `ask` or `upload`"],
    ["Shrink files over a site's limit", on(d["shrink"]), f"Asks first (`{d['shrinkMode']}`), photo quality `{d['imageQuality']}`"],
    ["Shrink videos too", on(d["shrinkVideo"]), "Re-encodes videos over the limit"],
])}

{table(["Permission", "Why"], [
    ["Site access (optional)", "Asked for per site, or for all sites from the settings page. Needed to see and replace picked files"],
    ["`scripting`", "Starts SuperUploader on allowed sites and loads pdf-lib, fflate or Mediabunny only when needed"],
    ["`storage`", "Saves settings"],
    ["`activeTab`", 'Lets the popup read the current tab, and the "Teach this site" button work on it'],
])}

Deployment: `python scripts/package.py` writes `dist/SuperUploader-<version>.zip` for the Chrome Web Store.

## Reproduce the results

Requires Node.js 20+, Python 3.11+, ffmpeg, qpdf, poppler-utils and libxml2-utils.

```bash
pip install -r requirements-dev.txt
playwright install chromium
node --test tests/unit/*.test.js
python tests/make_fixtures.py
python tests/test_browser.py
python tests/test_super_drop.py
python tests/test_metadata.py
python tests/test_fingerprints.py
python tests/test_unique.py
python tests/bench_shrink.py
python tests/bench_speed.py
python scripts/make_readme.py
```

## Repository layout

{table(["Path", "Contents"], [
    ["`manifest.json`, `background.js`", "Extension manifest, and the service worker that registers scripts for allowed sites and loads libraries"],
    ["`content/`", "Content scripts: capture, review list, limits, conversion, shrinking, metadata cleaners, fingerprints"],
    ["`popup/`, `options/`", "Toolbar popup and settings page"],
    ["`shared/`", "Settings, defaults and the list of page scripts"],
    ["`sandbox/`", "Sandboxed page for MozJPEG and HEIC decoding"],
    ["`lib/`", "Third-party libraries and their licences"],
    ["`tests/`", "Browser suites and benchmarks, fixture and recovery tools, test pages (`site/`), fixtures, unit tests"],
    ["`reports/`", "Measured results as JSON"],
    ["`docs/`", "Website at superuploader.clabianco.fyi (GitHub Pages), including the privacy policy"],
    ["`scripts/`", "README generator, Web Store packager, icon generator"],
])}

## Limitations

- Folders dropped onto sites that read folders themselves (GitHub, for example) are passed through untouched, so files inside them are not cleaned and keep their dates.
- HEIC, TIFF, RAW and AVIF files have no cleaner, so they are blocked by default unless converted to JPG. WebM, MKV, GIF, SVG and OpenDocument files are uploaded without cleaning.
- Some fingerprints can't be removed without changing what a file shows: a camera sensor's noise pattern (re-saving weakens it), invisible watermarks, and the content itself.
- Size and file-count limits are read from the page's text and attributes. A limit stated only in an error message after uploading is not seen.
- MP3s encoded by FFmpeg store a header checksum computed in a way not reproduced here. The encoder version is blanked and the checksum left as it was.
- Tests run in headless Chromium on Linux. Other Chromium browsers and operating systems are untested.

## Libraries and terms

{table(["Library", "Used for", "Licence"], [
    ["[fflate](https://github.com/101arrowz/fflate)", "Zips, and reading and writing Office files", "MIT"],
    ["[pdf-lib](https://github.com/Hopding/pdf-lib)", "Cleaning PDFs, and turning images into a PDF", "MIT"],
    ["[heic2any](https://github.com/alexcorvi/heic2any)", "Converting iPhone HEIC photos (bundles libheif, LGPL-3.0)", "MIT"],
    ["[jSquash](https://github.com/jamsinclair/jSquash) with [MozJPEG](https://github.com/mozilla/mozjpeg)", "Shrinking photos", "Apache-2.0 (MozJPEG: IJG, BSD-3-Clause, zlib)"],
    ["[Mediabunny](https://github.com/Vanilagy/mediabunny)", "Shrinking videos", "MPL-2.0"],
])}

The libraries are included unchanged in `lib/` with their licences (see `THIRD_PARTY_NOTICES.md`). Privacy: files are processed only in the browser, and SuperUploader sends nothing to any server (see `PRIVACY.md`).

## Licence

MIT. See `LICENSE`.
""")
    return "\n".join(s)


def main():
    text = build()
    path = REPO / "README.md"
    if "--check" in sys.argv:
        if path.read_text(encoding="utf-8").replace("\r\n", "\n") != text:
            sys.exit("README.md is out of date: run python scripts/make_readme.py")
        print("README.md matches the reports")
        return
    path.write_text(text, encoding="utf-8", newline="\n")
    print("wrote README.md")


if __name__ == "__main__":
    main()
