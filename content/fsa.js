// Cleans files picked with Chrome's newer file picker
// (window.showOpenFilePicker). content/page-hooks.js sends them here from
// the page's world; they go through the same steps as any upload (metadata
// removal and so on), and the cleaned files go back. A file SuperUploader
// leaves out (for example one whose metadata couldn't be removed, under
// "Don't upload") comes back as null, and the site doesn't get it.

(function () {
  window.addEventListener("message", async (e) => {
    if (e.source !== window || !e.data || e.data.su !== "fsa-clean") return;
    const { id, files } = e.data;
    if (!Array.isArray(files) || !files.every((f) => f instanceof File)) return;
    window.postMessage({ su: "fsa-ack", id }, "*");
    let out = null;
    try {
      if (SU.isOn()) {
        const ctx = SU.makeContext(null, { picker: true });
        // One by one, so each answer lines up with the file it came from.
        out = [];
        for (const f of files) {
          const [r] = await SU.runProcessors([f], ctx);
          out.push(r || null);
        }
      }
    } catch (err) {
      console.error("[SuperUploader]", err);
      out = null;
    }
    window.postMessage({ su: "fsa-result", id, files: out }, "*");
  });
})();
