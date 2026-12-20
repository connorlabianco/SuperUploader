# SuperUploader

A Chrome extension that fixes annoying file uploads.

Some sites make you upload files one at a time, with an "Add another file" button after each one. SuperUploader lets you pick all your files (or a whole folder) at once and handles the rest: it uploads them all together if the site allows it, or one by one if it doesn't.

It can also remove hidden information from your files before they upload, zip folders, convert files a site won't accept, and shrink files that are too big.

**Everything happens in your browser. Your files are never sent anywhere except the site you're uploading to.**

> Status: early development. Features are being added one at a time; see the roadmap below.

## Install (development version)

1. Download or clone this repository.
2. Open `chrome://extensions` in Chrome.
3. Turn on **Developer mode** (top right).
4. Click **Load unpacked** and choose the repository folder.
5. Pin SuperUploader from the puzzle-piece menu so its icon stays in your toolbar.

## How to use

- **Pick several files at once** on any upload button, even ones that normally take one file.
- On sites that take one file per upload box, SuperUploader **adds them one at a time**: it waits for the site, clicks "Add another file", and fills in the next file.
- If a site truly accepts only one file, SuperUploader tells you and offers to zip them into one upload instead.
- A small box on the page shows progress, like "Uploading 3 of 8: invoice.pdf".
- **Upload a whole folder:** hold Alt (Option on a Mac) while clicking an upload button.
- **Drag and drop folders** onto upload boxes and drop zones.
- When you pick several files or a folder, SuperUploader asks if you want to **create a zip**. Turn on "Zip dropped folders" in the popup to zip folders you drag in.
- **Removes hidden metadata** (location, device, author, dates) from photos (JPG, PNG, WebP), Word, Excel and PowerPoint files, PDFs and videos and audio before they upload. Photo rotation is kept, and photos aren't re-saved, so there's no quality loss. If metadata can't be removed, the file isn't uploaded and you're told why.
- **Converts files a site won't accept** (iPhone HEIC photos to JPG, PNG and WebP to JPG, Word to PDF, images to PDF), after asking: Yes, Yes to all, or Skip.
- **Shrinks photos** that are over a site's size limit (like "Max 5 MB"), after asking.
- Turn SuperUploader off for a site with **On for this site** in the toolbar popup.
- Every option has an explanation on the **settings page** (the gear in the popup).

## Roadmap

- [x] Popup with "On for this site" checkbox
- [x] Upload all files at once on sites that allow multiple files
- [x] Upload one by one on sites with an "Add another file" button
- [x] Tell you when a site only allows 1 file
- [x] Upload progress on the page
- [x] Upload a whole folder
- [x] Drag and drop folders
- [x] Zip multiple files or a folder into one upload
- [x] Remove hidden metadata from photos
- [x] Remove hidden metadata from Word, Excel and PowerPoint files
- [x] Remove hidden metadata from PDFs
- [x] Remove hidden metadata from videos and audio
- [x] Settings page
- [x] Convert files a site won't accept (for example iPhone HEIC photos to JPG)
- [x] Shrink photos that are over a site's size limit
- [ ] "Teach this site" for unusual upload pages

## Project layout

```
manifest.json          Extension manifest (Manifest V3)
background.js          Service worker: loads libraries when needed
shared/                Settings and defaults used everywhere
content/               Runs on web pages: catches uploads and prepares files
popup/                 The toolbar popup
options/               The settings page
sandbox/               Sandboxed page for HEIC conversion
lib/                   Third-party libraries (see THIRD_PARTY_NOTICES.md)
icons/                 Toolbar icons
scripts/make_icons.py  Redraws the icons (needs Pillow)
```

## License

MIT. See [LICENSE](LICENSE). Included libraries are listed in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
