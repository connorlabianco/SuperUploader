// Whole-folder uploads.
// - Hold Alt (Option on Mac) while clicking an upload button to pick a folder.
// - Reads every file inside a folder, including subfolders.

(function () {
  // System files nobody means to upload.
  const JUNK = /^(\.ds_store|thumbs\.db|desktop\.ini|\._.*)$/i;

  // Name of the folder the files came from, if they all came from one.
  SU.folderNameOf = function (files) {
    const first = SU.pathOf(files[0] || { name: "" });
    if (!first.includes("/")) return null;
    const top = first.split("/")[0];
    return files.every((f) => SU.pathOf(f).startsWith(top + "/")) ? top : null;
  };

  // Drops hidden and system files, and notes the folder name.
  SU.prepareFiles = function (files, ctx) {
    const kept = files.filter((f) => !JUNK.test(f.name) && !f.name.startsWith("."));
    ctx.folderName = SU.folderNameOf(kept);
    return kept;
  };

  // Reads all files from dropped folder entries, keeping their paths.
  SU.readEntries = async function (entries) {
    const files = [];
    async function walk(entry) {
      if (entry.isFile) {
        const file = await new Promise((res, rej) => entry.file(res, rej));
        SU.paths.set(file, entry.fullPath.replace(/^\//, ""));
        files.push(file);
      } else if (entry.isDirectory) {
        const reader = entry.createReader();
        // readEntries returns results in batches until it returns none.
        for (;;) {
          const batch = await new Promise((res, rej) => reader.readEntries(res, rej));
          if (!batch.length) break;
          for (const child of batch) await walk(child);
        }
      }
    }
    for (const entry of entries) await walk(entry);
    return files;
  };

  // Alt-click: switch the picker to choosing a folder.
  let altAt = 0;
  window.addEventListener(
    "pointerdown",
    (e) => {
      altAt = e.altKey ? Date.now() : 0;
    },
    true
  );

  SU.onPickerOpen = function (input, e) {
    if (e.altKey || Date.now() - altAt < 1000) {
      input.dataset.suFolder = "1";
      input.webkitdirectory = true;
    }
  };

  SU.onPickerClose = function (input) {
    if (input.dataset.suFolder) {
      input.webkitdirectory = false;
      delete input.dataset.suFolder;
    }
  };
})();
