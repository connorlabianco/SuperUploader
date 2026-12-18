// Drag and drop onto upload boxes and drop zones.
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

    e.preventDefault();
    e.stopImmediatePropagation();

    const target = realTarget(e);
    const point = { clientX: e.clientX, clientY: e.clientY };
    (async () => {
      const files = hasFolder ? await SU.readEntries(entries) : plain;
      if (SU.isFileInput(target)) {
        SU.handlePick(target, files, { origMultiple: target.multiple, dropped: true });
      } else {
        SU.handleDrop(target, files, point);
      }
    })().catch((err) => console.error("[SuperUploader]", err));
  }

  // Hands files to a drop zone by replaying the drop with the prepared files.
  function replayDrop(target, files, point) {
    const dt = new DataTransfer();
    for (const f of files) dt.items.add(f);
    SU.dispatching = true;
    try {
      for (const type of ["dragenter", "dragover", "drop"]) {
        target.dispatchEvent(
          new DragEvent(type, {
            bubbles: true,
            cancelable: true,
            composed: true,
            dataTransfer: dt,
            ...point,
          })
        );
      }
    } finally {
      SU.dispatching = false;
    }
  }

  SU.handleDrop = async function (target, files, point) {
    const ctx = SU.makeContext(null, { dropped: true });
    if (SU.prepareFiles) files = SU.prepareFiles(files, ctx);
    if (!files.length) return;
    try {
      const zip = ctx.folderName && SU.settings.zipDroppedFolders && SU.makeZip;
      if (zip) ctx.zipping = true;
      let list = await SU.runProcessors(files, ctx);
      if (zip && list.length) list = [await SU.makeZip(list, ctx)];
      if (list.length) replayDrop(target, list, point);
      if (SU.progress) SU.progress.finished(list.length);
    } catch (err) {
      console.error("[SuperUploader]", err);
      SU.say("Something went wrong, so your files were added unchanged.");
      replayDrop(target, files, point);
    }
  };

  window.addEventListener("drop", onDrop, true);
})();
