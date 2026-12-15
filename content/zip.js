// Zip files: builds a .zip from picked files or a folder (keeping folder
// paths), and asks "Create zip?" when several files are picked.

(function () {
  // Makes every path inside the zip unique: "a.txt", "a (2).txt"...
  function uniquePaths(files) {
    const seen = new Set();
    return files.map((f) => {
      let path = SU.pathOf(f);
      if (seen.has(path)) {
        const dot = path.lastIndexOf(".");
        const base = dot > path.lastIndexOf("/") ? path.slice(0, dot) : path;
        const ext = dot > path.lastIndexOf("/") ? path.slice(dot) : "";
        let n = 2;
        while (seen.has(`${base} (${n})${ext}`)) n++;
        path = `${base} (${n})${ext}`;
      }
      seen.add(path);
      return path;
    });
  }

  SU.makeZip = async function (files, ctx = {}) {
    await SU.loadLib("fflate");
    const paths = uniquePaths(files);
    const entries = {};
    for (let i = 0; i < files.length; i++) {
      entries[paths[i]] = [new Uint8Array(await files[i].arrayBuffer()), { mtime: new Date() }];
    }
    // zipSync avoids web workers, which some sites' security rules block.
    const data = fflate.zipSync(entries, { level: 6 });
    const name = (ctx.folderName || `${files.length} files`) + ".zip";
    return new File([data], name, { type: "application/zip" });
  };

  // Asks whether to zip several picked files. Returns true to zip.
  SU.decideZip = async function (files, ctx) {
    if (files.length < 2 || !SU.settings.offerZip || !SU.ui) return false;
    if (ctx.input && SU.accepts && !SU.accepts(ctx.input.accept, "a.zip", "application/zip")) {
      return false;
    }
    const text = ctx.folderName
      ? `The folder "${ctx.folderName}" has ${files.length} files.`
      : `${files.length} files selected.`;
    const choice = await SU.ui.ask(text, [
      { key: "zip", label: "Create zip" },
      { key: "separate", label: "Upload separately" },
    ]);
    return choice === "zip";
  };
})();
