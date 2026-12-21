# SuperUploader

A Chrome extension that fixes annoying file uploads.

Some sites make you upload files one at a time, with an "Add another file" button after each one. SuperUploader lets you pick all your files (or a whole folder) at once and handles the rest: it uploads them all together if the site allows it, or one by one if it doesn't.

It can also remove hidden information from your files before they upload, zip folders, convert files a site won't accept, and shrink files that are too big.

**Everything happens in your browser. Your files are never sent anywhere except the site you're uploading to.**

## Install (development version)

1. Download or clone this repository.
2. Open `chrome://extensions` in Chrome.
3. Turn on **Developer mode** (top right).
4. Click **Load unpacked** and choose the repository folder.
5. Pin SuperUploader from the puzzle-piece menu so its icon stays in your toolbar.

## How to use

SuperUploader does nothing until you choose where it works. On a site, open the popup and tick **On for this site** (Chrome asks you to allow it), or choose **Turn on for all websites** on the settings page, which opens when you first install it.

- **Pick several files at once** on any upload button, even ones that normally take one file.
- On sites that take one file per upload box, SuperUploader **adds them one at a time**: it waits for the site, clicks "Add another file", and fills in the next file.
- If a site truly accepts only one file, SuperUploader tells you and offers to zip them into one upload instead.
- A small box on the page shows progress, like "Uploading 3 of 8: invoice.pdf", with a **Cancel** button. Uploads of 10 or more files always show it.
- If a site says how many files it takes (like "Up to 10 files") and you pick more, SuperUploader says so first and offers to cancel, upload only that many, or make a zip. A folder with more than 100 files asks before uploading, in case it was picked by accident.
- **Upload a whole folder:** hold Alt (Option on a Mac) while clicking an upload button.
- **Drag and drop folders:** sites that take folders (like GitHub) get them exactly as they are. Turn on "Zip dropped folders" in the popup to send a dropped folder as one zip instead.
- When you pick several files or a folder, a **review list** shows them first: remove any, spot duplicates, see which are over the site's limits, or make a zip instead. Enter uploads, Esc cancels.
- **Folders skip clutter:** `node_modules`, `.git`, system files like `.DS_Store`, and anything the folder's `.gitignore` lists are left out, and you're told how many. If some files in a folder can't be read, the rest still upload.
- **Removes hidden metadata** (location, device, author, dates) from photos (JPG, PNG, WebP), Word, Excel and PowerPoint files, PDFs and videos and audio before they upload. It's erased, not hidden: a forensic test planted 196 unique markers across these formats (EXIF, XMP, IPTC, thumbnails, earlier saves of a PDF, Office comment authors and file paths, ID3 and APE tags…) and none could be recovered afterwards. Photo rotation is kept, and photos aren't re-saved, so there's no quality loss. If metadata can't be removed, the file isn't uploaded and you're told why.
- **Removes fingerprints:** details that don't name you but can link a file to your device, your apps or your other files. On by default: unique IDs (Word revision IDs, PowerPoint and Excel object IDs, the PDF file ID, photo IDs, content credentials in videos), app and encoder names (including the encoder settings written inside videos and MP3s), and the file's "last modified" date. Optional: removing dates and device names from file names (`PXL_20240501_183012.jpg` → `photo.jpg`), re-saving photos to replace compression details that identify the camera, and **making every upload unique**: a few random characters in a spot apps ignore give the same file a different hash (SHA-256, MD5) each time, so uploads can't be matched by hash. Some fingerprints can't be removed by any app without changing what the file shows: a camera sensor's faint noise pattern, invisible watermarks, and the content itself.
- **Converts files a site won't accept** (iPhone HEIC photos to JPG, PNG and WebP to JPG, Word to PDF, images to PDF), after asking: Yes, Yes to all, or Skip.
- **Shrinks photos** that are over a site's size limit (like "Max 5 MB"), after asking, using the MozJPEG encoder for sharper results at the same size. Transparent images stay transparent. With "Shrink videos too" on, videos are re-encoded to fit as well.
- Also works with newer upload methods: sites that use the File System Access picker, hidden upload boxes, and closed shadow DOM components.
- If SuperUploader can't find a site's "add another file" button, choose **Teach this site** in the popup and click the button once.
- Turn SuperUploader on or off for a site with **On for this site** in the toolbar popup.
- Every option has an explanation on the **settings page** (the gear in the popup).

## Troubleshooting

- **Nothing happens on a page:** Chrome doesn't let any extension work on the Chrome Web Store (including its developer dashboard), on `chrome://` pages, or on the New Tab page. The popup tells you when you're on one of these.
- **Nothing happens on a regular site:** open the popup. If "On for this site" isn't ticked, tick it. If it says SuperUploader isn't running on the page, click "Reload this page".

## Project layout

```
manifest.json          Extension manifest (Manifest V3)
background.js          Service worker: starts SuperUploader on allowed sites, loads libraries
shared/                Settings, defaults and the list of page scripts
content/               Runs on web pages: catches uploads and prepares files
popup/                 The toolbar popup
options/               The settings page
sandbox/               Sandboxed page for HEIC conversion and MozJPEG
lib/                   Third-party libraries (see THIRD_PARTY_NOTICES.md)
icons/                 Toolbar icons
scripts/make_icons.py  Redraws the icons (needs Pillow)
```

## Privacy

SuperUploader collects no data and makes no network requests of its own. See [PRIVACY.md](PRIVACY.md).

## License

MIT. See [LICENSE](LICENSE). Included libraries are listed in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
