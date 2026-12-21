// Drag and drop onto upload boxes and drop zones.
// SuperUploader steps in when dropped files need preparing (for example
// removing metadata), or to zip dropped folders when that's turned on.
// Otherwise the site handles the drop normally.
//
// Dropped folders are left to the site unless "Zip dropped folders" is on.
// Sites like GitHub read the folder structure from the drop itself, and
// files handed over one by one would lose it.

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
    const target = realTarget(e);
    const toInput = SU.isFileInput(target);

    // Upload boxes made for folders keep their folder paths only if the
    // browser handles the drop itself.
    if (toInput && target.webkitdirectory) return;
    if (hasFolder && !SU.settings.zipDroppedFolders) {
      // Left to the site, but say so if the folder is over its file limit.
      if (!toInput && SU.warnFolderLimit) SU.warnFolderLimit(entries, target).catch(() => {});
      return;
    }
    if (!hasFolder && !SU.wouldProcess(plain)) return;

    e.preventDefault();
    e.stopImmediatePropagation();

    const point = { clientX: e.clientX, clientY: e.clientY };
    (async () => {
      const stats = {};
      const files = hasFolder ? await SU.readEntries(entries, stats) : plain;
      const read = { readSkipped: stats.skipped, readFailed: stats.failed };
      if (toInput) {
        SU.handlePick(target, files, { origMultiple: target.multiple, dropped: true, folderDrop: hasFolder, ...read });
      } else {
        SU.handleDrop(target, files, point, hasFolder, read);
      }
    })().catch((err) => console.error("[SuperUploader]", err));
  }

  function fire(target, type, dataTransfer, point) {
    SU.dispatching = true;
    try {
      target.dispatchEvent(
        new DragEvent(type, { bubbles: true, cancelable: true, composed: true, dataTransfer, ...point })
      );
    } finally {
      SU.dispatching = false;
    }
  }

  // Hands files to a drop zone by replaying the drop with the prepared files.
  // Only "drop" is replayed: the site already saw the real dragenter and
  // dragover, and repeating them would count the drag twice on sites that
  // track it. (content/replay-main.js lets sites that read the drop with
  // getAsFileSystemHandle() get these files too.)
  function replayDrop(target, files, point) {
    const dt = new DataTransfer();
    for (const f of files) dt.items.add(f);
    fire(target, "drop", dt, point);
  }

  // When no files are handed over (all were left out), the site never sees
  // the end of the drag. A dragleave lets it clear its hover highlight.
  function endDrag(target, point) {
    fire(target, "dragleave", new DataTransfer(), point);
  }

  SU.handleDrop = async function (target, files, point, hasFolder, read = {}) {
    const ctx = SU.makeContext(null, { dropped: true, ...read });
    if (SU.prepareFiles) files = await SU.prepareFiles(files, ctx);
    if (!files.length) return endDrag(target, point);
    try {
      if (SU.checkFileCount) {
        const answer = await SU.checkFileCount(files, ctx, target);
        if (!answer) return endDrag(target, point);
        files = answer.files;
      }
      const zip = (hasFolder && SU.settings.zipDroppedFolders || ctx.forceZip) && SU.makeZip;
      if (zip) ctx.zipping = true;
      let list = await SU.runProcessors(files, ctx);
      if (zip && list.length) list = [await SU.makeZip(list, ctx)];
      if (list.length) replayDrop(target, list, point);
      else endDrag(target, point);
      if (SU.progress) SU.progress.finished(list.length);
    } catch (err) {
      if (SU.progress) SU.progress.stop();
      if (err === SU.CANCELLED) {
        SU.say("Upload cancelled. No files were added.");
        return endDrag(target, point);
      }
      console.error("[SuperUploader]", err);
      SU.say("Something went wrong, so your files were added unchanged.");
      replayDrop(target, files, point);
    }
  };

  window.addEventListener("drop", onDrop, true);
})();
