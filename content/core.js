// SuperUploader core: shared state and helpers used by every other part
// of the content script. Each feature lives in its own file and plugs in
// through the SU object, so features can be added one at a time.

const SU = (globalThis.SU = {
  settings: suMerge(SU_DEFAULTS, {}),

  // True while SuperUploader itself is putting files into the page, so our
  // own listeners don't intercept the events we fire.
  dispatching: false,

  // File processors (metadata removal, conversion, shrinking...).
  // Each is { name, order, wants(file), run(file, ctx) -> File | null }.
  // Returning null leaves the file out of the upload.
  processors: [],

  // Original folder paths for files that came from a folder.
  paths: new WeakMap(),
});

// Keep settings up to date in every tab.
suGetSettings().then((s) => (SU.settings = s));
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "sync") suGetSettings().then((s) => (SU.settings = s));
});

// Is SuperUploader on for this site?
SU.isOn = function () {
  const s = SU.settings;
  return s.enabled && !s.disabledSites.includes(location.hostname);
};

SU.sleep = (ms) => new Promise((r) => setTimeout(r, ms));

SU.isFileInput = (el) => el instanceof HTMLInputElement && el.type === "file";

SU.isVisible = function (el) {
  if (!el || !el.isConnected) return false;
  const r = el.getBoundingClientRect();
  if (r.width === 0 && r.height === 0) return false;
  const st = getComputedStyle(el);
  return st.visibility !== "hidden" && st.display !== "none";
};

// Shows a short message on the page if the message box is available,
// otherwise logs it.
SU.say = function (message) {
  if (SU.ui) SU.ui.toast(message);
  else console.info("[SuperUploader]", message);
};

SU.pathOf = (file) => SU.paths.get(file) || file.webkitRelativePath || file.name;

// Sizes in the same units sites use: 1 KB = 1,000 bytes.
SU.formatSize = function (bytes) {
  if (bytes < 1000) return bytes + " B";
  if (bytes < 1e6) return Math.round(bytes / 1000) + " KB";
  return (bytes / 1e6).toFixed(1).replace(/\.0$/, "") + " MB";
};

// Puts files into an upload box and fires the events a site listens for,
// exactly as if the user had picked them.
SU.setFiles = function (input, files) {
  const dt = new DataTransfer();
  for (const f of files) dt.items.add(f);
  SU.dispatching = true;
  try {
    input.files = dt.files;
    input.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
    input.dispatchEvent(new Event("change", { bubbles: true, composed: true }));
  } finally {
    SU.dispatching = false;
  }
};

SU.addProcessor = function (processor) {
  SU.processors.push(processor);
  SU.processors.sort((a, b) => a.order - b.order);
};

// Would any processor change one of these files? Used to decide whether
// a drag-and-drop needs to be handled by SuperUploader.
SU.wouldProcess = (files) =>
  files.some((f) => SU.processors.some((p) => p.wants(f)));

// Runs every file through the processors in order.
SU.runProcessors = async function (files, ctx) {
  const out = [];
  for (const original of files) {
    let file = original;
    for (const p of SU.processors) {
      if (!file) break;
      if (!p.wants(file)) continue;
      const result = await p.run(file, ctx);
      if (result && result !== file) {
        const path = SU.pathOf(file);
        SU.paths.set(result, path.slice(0, path.lastIndexOf("/") + 1) + result.name);
      }
      file = result;
    }
    if (file) out.push(file);
  }
  return out;
};

// Shared details about one upload, passed to every processor.
SU.makeContext = function (input, extra = {}) {
  return {
    input,                                  // the upload box, or null for a drop zone
    accept: input ? input.accept : "",      // file types the box accepts
    answers: {},                            // remembers "Yes to all" per question
    ...extra,
  };
};
