// Runs in the page's own JavaScript world, not the extension's.
// Lets SuperUploader see two kinds of upload it otherwise can't:
//
// 1. Upload boxes that are never added to the page (a site makes an
//    <input type=file> in code and calls .click() on it, as webmail does).
//    Such a box is put in a hidden holder on the page just while it's in
//    use, so SuperUploader's listeners can hear it.
// 2. Chrome's newer file picker, window.showOpenFilePicker(). The files the
//    user picks are sent to SuperUploader for cleaning, and the site gets
//    the cleaned files. Files that didn't change keep their real handles.
//
// Messages between this world and SuperUploader's go through
// window.postMessage. A page could send the same messages, but the most it
// could do is have its own files cleaned, so nothing can be abused.

(function () {
  // --- 1. Upload boxes that aren't on the page ------------------------------

  let holder = null;
  function holdOnPage(input) {
    if (input.type !== "file" || input.isConnected) return;
    if (!holder || !holder.isConnected) {
      holder = document.createElement("div");
      holder.hidden = true;
      holder.setAttribute("aria-hidden", "true");
      (document.body || document.documentElement).appendChild(holder);
    }
    holder.appendChild(input);
    // Take it off the page again once the pick is over (SuperUploader may
    // still be preparing the files, so give it time).
    const done = () => setTimeout(() => input.parentNode === holder && input.remove(), 60000);
    input.addEventListener("change", done, { once: true });
    input.addEventListener("cancel", done, { once: true });
  }

  const proto = HTMLInputElement.prototype;
  for (const name of ["click", "showPicker"]) {
    const original = proto[name];
    if (typeof original !== "function") continue;
    proto[name] = function () {
      try {
        holdOnPage(this);
      } catch {}
      return original.apply(this, arguments);
    };
  }

  // --- 2. showOpenFilePicker --------------------------------------------------

  const openPicker = window.showOpenFilePicker;
  if (typeof openPicker !== "function") return;

  // Asks SuperUploader to clean these files. Resolves with the cleaned
  // files, or null if SuperUploader isn't running or is off for this site.
  function clean(files) {
    return new Promise((resolve) => {
      const id = Math.random().toString(36).slice(2) + Date.now().toString(36);
      let acked = false;
      function onMessage(e) {
        if (e.source !== window || !e.data || e.data.id !== id) return;
        if (e.data.su === "fsa-ack") {
          acked = true;
          return;
        }
        if (e.data.su !== "fsa-result") return;
        window.removeEventListener("message", onMessage);
        resolve(e.data.files || null);
      }
      window.addEventListener("message", onMessage);
      window.postMessage({ su: "fsa-clean", id, files }, "*");
      // No answer at all: SuperUploader isn't here. Don't hold the site up.
      setTimeout(() => {
        if (!acked) {
          window.removeEventListener("message", onMessage);
          resolve(null);
        }
      }, 1500);
    });
  }

  // A handle for a cleaned file. It is a real FileSystemFileHandle as far
  // as instanceof goes; reading works, writing back does not.
  function standIn(file) {
    const handle = Object.create(FileSystemFileHandle.prototype);
    Object.defineProperties(handle, {
      kind: { value: "file" },
      name: { value: file.name },
      getFile: { value: async () => file },
      isSameEntry: { value: async (other) => other === handle },
      queryPermission: { value: async () => "granted" },
      requestPermission: { value: async () => "granted" },
    });
    return handle;
  }

  window.showOpenFilePicker = async function () {
    const handles = await openPicker.apply(this, arguments);
    try {
      const files = await Promise.all(handles.map((h) => h.getFile()));
      const cleaned = await clean(files);
      if (!cleaned) return handles;
      // null = SuperUploader left that file out (it said why on the page).
      const out = [];
      handles.forEach((h, i) => {
        if (cleaned[i] === null) return;
        out.push(cleaned[i] !== files[i] ? standIn(cleaned[i]) : h);
      });
      // Every file was left out: behave as if the picker was cancelled.
      if (!out.length) throw new DOMException("The user aborted a request.", "AbortError");
      return out;
    } catch (err) {
      if (err && err.name === "AbortError") throw err;
      return handles;
    }
  };
})();
