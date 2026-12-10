// Whole-folder uploads.
// - Hold Alt (Option on Mac) while clicking an upload button to pick a folder.

(function () {
  // Name of the folder the files came from, if they all came from one.
  SU.folderNameOf = function (files) {
    const first = SU.pathOf(files[0] || { name: "" });
    if (!first.includes("/")) return null;
    const top = first.split("/")[0];
    return files.every((f) => SU.pathOf(f).startsWith(top + "/")) ? top : null;
  };

  // Notes the folder name.
  SU.prepareFiles = function (files, ctx) {
    ctx.folderName = SU.folderNameOf(files);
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
