// Settings shared by the popup, the settings page and the content scripts.
// Everything is saved in chrome.storage.sync. Anything the user hasn't
// changed falls back to these defaults.

// "var" (not const) so this file can be loaded into a page again after
// SuperUploader is updated, without an "already declared" error.
var SU_DEFAULTS = {
  // General
  enabled: true,            // SuperUploader on or off everywhere
  disabledSites: [],        // hostnames where the user turned it off
  showProgress: true,       // on-page "Uploading 3 of 8" box
  waitBetweenMs: 1000,      // pause between one-by-one uploads
  offerZip: true,           // show the review list (with "Create zip") for several files
  zipDroppedFolders: false, // zip folders dragged onto upload boxes
  dropTarget: true,         // show SuperUploader's own drop target while dragging files
  showPill: true,           // show the SuperUpload button on pages with upload boxes
  pillHiddenSites: [],      // sites where the SuperUpload button was hidden
  skipJunk: true,           // skip node_modules, .git and .gitignore'd files in folders

  // Metadata
  removeMetadata: true,
  meta: {
    photoLocation: true,
    photoCamera: true,
    photoDates: true,
    keepRotation: true,
    photoColorProfile: false, // removing can change colors
    docAuthor: true,
    docDates: true,
    docComments: false,       // removing can change content
    pdfInfo: true,
    pdfDates: true,
    avLocation: true,
    avDeviceDates: true,
    // Fingerprints: details that can link a file to a device, an app,
    // or other files, without saying who you are.
    fpIds: true,              // unique IDs (documents, revisions, slides, PDF file ID...)
    fpTools: true,            // app and encoder names and versions
    fpFileDates: true,        // the file's "last modified" date
    fpNames: false,           // dates and device names in file names (changes names)
    fpResave: false,          // re-save photos (lowers quality slightly)
    fpUnique: false,          // a different hash for every upload
  },
  metaFailure: "block",     // "block" | "ask" | "upload"

  // Conversion
  convert: {
    heic: true,
    pngWebp: true,
    word: true,
    imagesToPdf: true,
  },
  convertMode: "ask",       // "ask" | "always"

  // Compression
  shrink: true,
  shrinkMode: "ask",        // "ask" | "always"
  shrinkVideo: false,       // re-encode videos over a site's limit (slow)
  imageQuality: "high",     // "high" | "medium" | "low"

  // Sites taught with "Teach this site": hostname -> { selector, text }
  taughtSites: {},
};

// Fills in defaults, including inside nested groups like `meta`.
function suMerge(defaults, saved) {
  const out = { ...defaults };
  for (const key of Object.keys(saved || {})) {
    const d = defaults[key];
    const v = saved[key];
    out[key] =
      d && typeof d === "object" && !Array.isArray(d) && v && typeof v === "object"
        ? { ...d, ...v }
        : v;
  }
  return out;
}

async function suGetSettings() {
  const saved = await chrome.storage.sync.get(null);
  return suMerge(SU_DEFAULTS, saved);
}

function suSaveSettings(changes) {
  return chrome.storage.sync.set(changes);
}
