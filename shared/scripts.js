// The scripts SuperUploader adds to web pages, in load order. The
// background registers them for the sites the user has turned it on for.

var SU_PAGE_SCRIPTS = [
  // In the page's own world: small hooks the extension's world can't make.
  { id: "su-page", world: "MAIN", js: ["content/replay-main.js", "content/page-hooks.js"] },
  // In SuperUploader's own isolated world: everything else.
  { id: "su-main", world: "ISOLATED", js: [
    "shared/settings.js",
    "content/core.js",
    "content/ui.js",
    "content/progress.js",
    "content/detect.js",
    "content/picker.js",
    "content/one-by-one.js",
    "content/single-file.js",
    "content/folders.js",
    "content/boxes.js",
    "content/super-drop.js",
    "content/dragdrop.js",
    "content/fsa.js",
    "content/libs.js",
    "content/sandbox.js",
    "content/zip.js",
    "content/file-limit.js",
    "content/review.js",
    "content/exif.js",
    "content/meta-core.js",
    "content/meta-jpeg.js",
    "content/meta-png.js",
    "content/meta-webp.js",
    "content/meta-office.js",
    "content/meta-pdf.js",
    "content/meta-av.js",
    "content/meta-failure.js",
    "content/convert.js",
    "content/convert-images.js",
    "content/convert-heic.js",
    "content/convert-word.js",
    "content/images-to-pdf.js",
    "content/size-limit.js",
    "content/shrink.js",
    "content/shrink-video.js",
    "content/fingerprint.js",
    "content/unique.js",
    "content/teach.js"
  ] },
];
