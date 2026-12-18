// Settings shared by the popup, the settings page and the content scripts.
// Everything is saved in chrome.storage.sync. Anything the user hasn't
// changed falls back to these defaults.

const SU_DEFAULTS = {
  // General
  enabled: true,            // SuperUploader on or off everywhere
  disabledSites: [],        // hostnames where the user turned it off
  showProgress: true,       // on-page "Uploading 3 of 8" box
  waitBetweenMs: 1000,      // pause between one-by-one uploads
  offerZip: true,           // ask "Create zip?" when several files are picked
  zipDroppedFolders: false, // zip folders dragged onto upload boxes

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
