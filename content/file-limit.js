// File-count limits: works out how many files a site takes at once (for
// example "Up to 10 files" or a data-max-files attribute), and checks a
// pick or folder against it before anything uploads. Also asks before
// uploading a very big folder, in case it was picked by accident.

(function () {
  // A folder with more files than this asks first, even with no limit.
  const BIG_FOLDER = 100;

  const NOUN = "(?:files?|attachments?|documents?|photos?|images?|uploads?|items?)";
  const TEXT = new RegExp(
    "(?:up\\s+to|max(?:imum)?(?:\\s+of)?|no\\s+more\\s+than|at\\s+most|limit(?:ed)?\\s+(?:of|to))\\s*(\\d{1,5})\\s+" + NOUN + "\\b" +
      "|(\\d{1,5})\\s+" + NOUN + "\\s+(?:max(?:imum)?|or\\s+(?:fewer|less)|at\\s+most|limit)\\b",
    "i"
  );
  const ATTRS = ["data-max-files", "data-maxfiles", "data-max-file-count", "data-max-number-of-files", "data-file-limit", "max-files"];

  // Returns the most files the site takes, or null if it doesn't say.
  SU.findFileLimit = function (el) {
    for (let n = el, level = 0; n && level < 5; level++, n = n.parentElement) {
      for (const a of ATTRS) {
        const v = n.getAttribute && n.getAttribute(a);
        if (v && /^\d+$/.test(v) && +v > 0) return +v;
      }
      // An upload box has no text of its own; a drop zone often does.
      if (level > 0 || !SU.isFileInput(n)) {
        const m = (n.innerText || "").slice(0, 3000).match(TEXT);
        if (m) return +(m[1] || m[2]);
      }
    }
    return null;
  };

  // Asks when there are more files than the site takes, or a very big
  // folder. Returns { files } to go on (maybe fewer files), or null to stop.
  // Sets ctx.forceZip when the user chooses a zip.
  SU.checkFileCount = async function (files, ctx, el) {
    if (!SU.ui) return { files };
    const n = files.length;
    const limit = SU.findFileLimit(el);
    const over = limit && n > limit;
    const big = !over && n > BIG_FOLDER;
    if (!over && !big) return { files };

    ctx.askedCount = true;
    const canZip =
      SU.makeZip && (!ctx.input || !SU.accepts || SU.accepts(ctx.input.accept, "a.zip", "application/zip"));
    const what = ctx.folderName ? `The folder "${ctx.folderName}" has ${n} files` : `You picked ${n} files`;
    const text = over ? `${what}, but this site takes at most ${limit}.` : `${what}. Upload all of them?`;

    // Cancel comes first, so Enter or Esc never starts a big upload by accident.
    const buttons = [{ key: "cancel", label: "Cancel" }];
    buttons.push(over ? { key: "first", label: `Upload the first ${limit}` } : { key: "all", label: `Upload all ${n}` });
    if (canZip) buttons.push({ key: "zip", label: "Create zip" });

    const choice = await SU.ui.ask(text, buttons, "cancel");
    if (choice === "cancel") return null;
    if (choice === "first") return { files: files.slice(0, limit) };
    if (choice === "zip") ctx.forceZip = true;
    return { files };
  };

  // Folders dropped on a site's own drop zone go straight to the site (so
  // it keeps the folder structure). If the site states a limit and the
  // folder is over it, say so, so the user isn't left wondering.
  SU.warnFolderLimit = async function (entries, target) {
    const limit = SU.findFileLimit(target);
    if (!limit || !SU.ui) return;
    const CAP = 10000;
    let count = 0;
    async function walk(entry) {
      if (count > CAP) return;
      if (entry.isFile) {
        count++;
        return;
      }
      const reader = entry.createReader();
      for (;;) {
        const batch = await new Promise((res, rej) => reader.readEntries(res, rej));
        if (!batch.length || count > CAP) break;
        for (const child of batch) await walk(child);
      }
    }
    for (const e of entries) await walk(e);
    if (count > limit) {
      const n = count > CAP ? `more than ${CAP.toLocaleString()}` : count;
      SU.ui.toast(`What you dropped has ${n} files, but this site takes at most ${limit}. It may not accept all of them.`, 10000);
    }
  };
})();
