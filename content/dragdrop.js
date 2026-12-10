// Drag and drop onto upload boxes.
// SuperUploader steps in when a folder is dropped, or when dropped files
// need preparing (for example removing metadata). Otherwise the site
// handles the drop normally.

(function () {
  const realTarget = (e) => (e.composedPath ? e.composedPath()[0] : e.target);

  function onDrop(e) {
    if (SU.dispatching || !SU.isOn() || !e.dataTransfer) return;
    const items = [...e.dataTransfer.items].filter((i) => i.kind === "file");
    if (!items.length) return;

    // Entries must be read right away, while the drop event is running.
    const entries = items.map((i) => i.webkitGetAsEntry && i.webkitGetAsEntry()).filter(Boolean);
    const hasFolder = entries.some((en) => en.isDirectory);
    const plain = [...e.dataTransfer.files];
    if (!hasFolder && !SU.wouldProcess(plain)) return;
    const target = realTarget(e);
    if (!SU.isFileInput(target)) return; // only upload boxes for now

    e.preventDefault();
    e.stopImmediatePropagation();

    (async () => {
      const files = hasFolder ? await SU.readEntries(entries) : plain;
      SU.handlePick(target, files, { origMultiple: target.multiple, dropped: true });
    })().catch((err) => console.error("[SuperUploader]", err));
  }

  window.addEventListener("drop", onDrop, true);
})();
