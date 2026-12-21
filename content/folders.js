// Whole-folder uploads.
// - Hold Alt (Option on Mac) while clicking an upload button to pick a folder.
// - Reads every file inside a folder, including subfolders. A file that
//   can't be read is skipped and reported; the rest still upload.
// - Skips clutter inside folders: system files, folders like node_modules
//   and .git, and anything a .gitignore in the folder lists.

(function () {
  // System files nobody means to upload. Other dotfiles, like .gitignore,
  // are real files and are kept.
  const JUNK = /^(\.ds_store|thumbs\.db|desktop\.ini|\._.*)$/i;

  // Folders that are only ever caches, dependencies or version-control data.
  // (Not "dist" or "build": those are often exactly what's being uploaded.
  // A .gitignore that lists them is still honored.)
  const SKIP_DIRS = new Set([
    "node_modules", ".git", ".svn", ".hg", "__pycache__", ".venv", "venv",
    ".pytest_cache", ".mypy_cache", ".next", ".nuxt", ".parcel-cache", ".cache", ".gradle",
  ]);

  const skipping = () => SU.settings.skipJunk !== false;

  // Name of the folder the files came from, if they all came from one.
  SU.folderNameOf = function (files) {
    const first = SU.pathOf(files[0] || { name: "" });
    if (!first.includes("/")) return null;
    const top = first.split("/")[0];
    return files.every((f) => SU.pathOf(f).startsWith(top + "/")) ? top : null;
  };

  // --- .gitignore -----------------------------------------------------------

  // Turns one .gitignore pattern into a regular expression.
  function globToRegex(glob) {
    let rx = "";
    for (let i = 0; i < glob.length; i++) {
      const c = glob[i];
      if (c === "*") {
        if (glob[i + 1] === "*") {
          i++;
          if (glob[i + 1] === "/") {
            i++;
            rx += "(?:.*/)?";
          } else rx += ".*";
        } else rx += "[^/]*";
      } else if (c === "?") rx += "[^/]";
      else if (c === "[") {
        const end = glob.indexOf("]", i + 1);
        if (end === -1) rx += "\\[";
        else {
          rx += "[" + glob.slice(i + 1, end).replace(/^!/, "^").replace(/\\/g, "\\\\") + "]";
          i = end;
        }
      } else rx += c.replace(/[.+^${}()|\\]/g, "\\$&");
    }
    return new RegExp("^" + rx + "$");
  }

  function parseGitignore(text, base) {
    const rules = [];
    for (let line of text.split(/\r?\n/)) {
      line = line.replace(/(?<!\\)\s+$/, "");
      if (!line || line.startsWith("#")) continue;
      let negate = false;
      if (line.startsWith("!")) {
        negate = true;
        line = line.slice(1);
      }
      if (line.startsWith("\\")) line = line.slice(1);
      const dirOnly = line.endsWith("/");
      if (dirOnly) line = line.slice(0, -1);
      // A slash anywhere but the end ties the pattern to this folder.
      const anchored = line.includes("/");
      if (line.startsWith("/")) line = line.slice(1);
      if (!line) continue;
      rules.push({ negate, dirOnly, anchored, rx: globToRegex(line) });
    }
    return { base, rules };
  }

  // Is this path (relative to the .gitignore's folder) ignored by it?
  // Returns true, false, or null if no rule mentions it.
  function ignoredBy(gi, rel) {
    const parts = rel.split("/");
    for (let k = 1; k <= parts.length; k++) {
      const isDir = k < parts.length;
      const sub = parts.slice(0, k).join("/");
      let state = null;
      for (const r of gi.rules) {
        if (r.dirOnly && !isDir) continue;
        if (r.rx.test(r.anchored ? sub : parts[k - 1])) state = !r.negate;
      }
      // Git never looks inside an ignored folder.
      if (isDir && state === true) return true;
      if (!isDir && state !== null) return state;
    }
    return null;
  }

  async function loadGitignores(files) {
    const list = [];
    for (const f of files) {
      if (f.name !== ".gitignore") continue;
      const path = SU.pathOf(f);
      try {
        list.push(parseGitignore(await f.text(), path.slice(0, path.length - ".gitignore".length)));
      } catch {}
    }
    // Shallow first, so deeper .gitignore files have the last word.
    return list.sort((a, b) => a.base.length - b.base.length);
  }

  // --- Preparing picked or dropped files --------------------------------------

  // Removes clutter from folder contents and notes the folder name.
  // A file the user picked or dropped by itself is always kept.
  SU.prepareFiles = async function (files, ctx) {
    const inFolder = (f) => SU.pathOf(f).includes("/");
    let kept = files.filter((f) => !(inFolder(f) && JUNK.test(f.name)));
    let skipped = files.length - kept.length;

    if (skipping() && kept.some(inFolder)) {
      const gitignores = await loadGitignores(kept);
      const before = kept.length;
      kept = kept.filter((f) => {
        if (!inFolder(f)) return true;
        const path = SU.pathOf(f);
        // Skipped folders (pick-a-folder gives every file, so check here too).
        if (path.split("/").slice(0, -1).some((d) => SKIP_DIRS.has(d))) return false;
        let ignored = false;
        for (const gi of gitignores) {
          if (!path.startsWith(gi.base)) continue;
          const v = ignoredBy(gi, path.slice(gi.base.length));
          if (v !== null) ignored = v;
        }
        return !ignored;
      });
      skipped += before - kept.length;
    }

    ctx.folderName = SU.folderNameOf(kept);
    const dirs = ctx.readSkipped || 0;
    if ((skipped || dirs) && SU.ui) {
      const parts = [];
      if (dirs) parts.push(`${dirs} folder${dirs === 1 ? "" : "s"}`);
      if (skipped) parts.push(`${skipped.toLocaleString()} file${skipped === 1 ? "" : "s"}`);
      SU.ui.toast(
        `Skipped ${parts.join(" and ")} of clutter (like node_modules, .git and what .gitignore lists). You can turn this off in settings.`,
        8000
      );
    }
    if (ctx.readFailed) {
      SU.say(`Couldn't read ${ctx.readFailed} file${ctx.readFailed === 1 ? "" : "s"} in the folder, so ${ctx.readFailed === 1 ? "it was" : "they were"} left out.`);
    }
    return kept;
  };

  // Reads all files from dropped folder entries, keeping their paths.
  // Clutter folders aren't even opened. A file or folder that can't be read
  // is counted in stats.failed and skipped; everything else still comes back.
  SU.readEntries = async function (entries, stats = {}) {
    stats.failed = stats.failed || 0;
    stats.skipped = stats.skipped || 0;
    const files = [];
    async function walk(entry, depth) {
      try {
        if (entry.isFile) {
          const file = await new Promise((res, rej) => entry.file(res, rej));
          SU.paths.set(file, entry.fullPath.replace(/^\//, ""));
          files.push(file);
        } else if (entry.isDirectory) {
          if (depth > 0 && skipping() && SKIP_DIRS.has(entry.name)) {
            stats.skipped++;
            return;
          }
          const reader = entry.createReader();
          // readEntries returns results in batches until it returns none.
          for (;;) {
            const batch = await new Promise((res, rej) => reader.readEntries(res, rej));
            if (!batch.length) break;
            for (const child of batch) await walk(child, depth + 1);
          }
        }
      } catch (err) {
        console.warn("[SuperUploader] couldn't read", entry.fullPath, err);
        stats.failed++;
      }
    }
    for (const entry of entries) await walk(entry, 0);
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
