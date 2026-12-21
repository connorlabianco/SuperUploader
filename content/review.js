// The review list: shown when several files are picked, before anything
// uploads. It lists each file with a thumbnail and size, flags duplicates
// and files over the site's size limit, warns when everything together is
// over the site's total limit, and lets the user remove files, make a zip
// instead, or cancel. Turned off with "Review files before uploading".

(function () {
  const MAX_THUMBS = 60;
  const thumbs = new WeakMap(); // file -> preview URL

  // A small preview for images. Other files show their type instead.
  async function thumbnail(file) {
    if (!/^image\//.test(file.type)) return null;
    try {
      const bmp = await createImageBitmap(file, { resizeWidth: 72, resizeQuality: "medium", imageOrientation: "from-image" });
      const c = new OffscreenCanvas(bmp.width, bmp.height);
      c.getContext("2d").drawImage(bmp, 0, 0);
      bmp.close();
      return URL.createObjectURL(await c.convertToBlob({ type: "image/jpeg", quality: 0.8 }));
    } catch {
      return null;
    }
  }

  // Marks files whose contents match an earlier one. Only files of the
  // same size are compared, by a fingerprint of their contents.
  async function findDuplicates(files) {
    const dup = new Set();
    const bySize = new Map();
    for (const f of files) {
      if (!bySize.has(f.size)) bySize.set(f.size, []);
      bySize.get(f.size).push(f);
    }
    for (const group of bySize.values()) {
      if (group.length < 2) continue;
      const seen = new Map();
      for (const f of group) {
        // Large files: name and size together are a strong enough match.
        const key = f.size > 50e6
          ? f.name + ":" + f.size
          : Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", await f.arrayBuffer())))
              .map((b) => b.toString(16).padStart(2, "0")).join("");
        if (seen.has(key)) dup.add(f);
        else seen.set(key, f);
      }
    }
    return dup;
  }

  // Returns { files, zip } to go on, or null if the user cancelled.
  SU.review = async function (files, ctx) {
    if (files.length < 2 || !SU.settings.offerZip || !SU.ui || ctx.askedCount) return { files, zip: false };

    const el = ctx.input || null;
    const perFile = el && SU.findSizeLimit ? SU.findSizeLimit(el) : null;
    const total = el && SU.findTotalLimit ? SU.findTotalLimit(el) : null;
    const canZip = SU.makeZip && (!el || !SU.accepts || SU.accepts(el.accept, "a.zip", "application/zip"));
    const dups = await findDuplicates(files);
    let list = files.slice();
    const urls = [];

    return new Promise((resolve) => {
      const box = SU.ui.dialog("SuperUploader", true);
      const head = document.createElement("div");
      const warn = document.createElement("div");
      warn.className = "warn";
      const ul = document.createElement("ul");
      ul.className = "list";
      ul.setAttribute("aria-label", "Files to upload");
      const row = document.createElement("div");
      row.className = "buttons";
      box.append(head, warn, ul, row);

      const upload = document.createElement("button");
      const zip = document.createElement("button");
      zip.textContent = "Create zip";
      const dedupe = document.createElement("button");
      dedupe.textContent = "Remove duplicates";
      const cancel = document.createElement("button");
      cancel.textContent = "Cancel";
      row.append(upload);
      if (canZip) row.append(zip);
      row.append(dedupe, cancel);

      function finish(result) {
        window.removeEventListener("keydown", onKey, true);
        box.remove();
        urls.forEach((u) => URL.revokeObjectURL(u));
        resolve(result);
      }
      function onKey(e) {
        if (e.key === "Escape") {
          e.stopPropagation();
          finish(null);
        }
      }

      function render() {
        const size = list.reduce((s, f) => s + f.size, 0);
        const what = ctx.folderName ? `The folder "${ctx.folderName}"` : "You picked";
        head.textContent = `${what} ${ctx.folderName ? "has" : ""} ${list.length} file${list.length === 1 ? "" : "s"}, ${SU.formatSize(size)} in all.`.replace("  ", " ");
        const notes = [];
        const dupCount = list.filter((f) => dups.has(f)).length;
        if (dupCount) notes.push(`${dupCount} duplicate${dupCount === 1 ? "" : "s"}.`);
        if (total && size > total) notes.push(`This site takes ${SU.formatSize(total)} in total; these come to ${SU.formatSize(size)}.`);
        warn.textContent = notes.join(" ");
        warn.hidden = !notes.length;
        dedupe.hidden = !dupCount;
        upload.textContent = `Upload ${list.length} file${list.length === 1 ? "" : "s"}`;
        upload.disabled = zip.disabled = list.length === 0;

        ul.replaceChildren();
        list.forEach((f, i) => {
          const li = document.createElement("li");
          li.className = "item";
          // Photos get a small preview; other files show their type.
          const isImage = /^image\//.test(f.type);
          const img = document.createElement(isImage ? "img" : "span");
          img.className = isImage ? "thumb" : "thumb kind";
          img.alt = "";
          if (!isImage) {
            const ext = (f.name.match(/\.([a-z0-9]{1,4})$/i) || [, "File"])[1];
            img.textContent = ext.toUpperCase();
          } else if (thumbs.has(f)) img.src = thumbs.get(f);
          else if (i < MAX_THUMBS) {
            thumbnail(f).then((u) => {
              if (!u) return;
              urls.push(u);
              thumbs.set(f, u);
              img.src = u;
            });
          }
          const text = document.createElement("div");
          text.className = "name";
          text.textContent = SU.pathOf(f);
          text.title = SU.pathOf(f);
          const meta = document.createElement("div");
          meta.className = "meta";
          meta.textContent = SU.formatSize(f.size);
          if (dups.has(f)) meta.insertAdjacentHTML("beforeend", '<span class="flag">Duplicate</span>');
          if (perFile && f.size > perFile) meta.insertAdjacentHTML("beforeend", `<span class="flag">Over ${SU.formatSize(perFile)}</span>`);
          text.appendChild(meta);
          const rm = document.createElement("button");
          rm.className = "remove";
          rm.textContent = "×";
          rm.setAttribute("aria-label", `Remove ${f.name}`);
          rm.addEventListener("click", () => {
            list = list.filter((x) => x !== f);
            render();
            upload.focus();
          });
          li.append(img, text, rm);
          ul.appendChild(li);
        });
      }

      upload.addEventListener("click", () => finish({ files: list, zip: false }));
      zip.addEventListener("click", () => finish({ files: list, zip: true }));
      dedupe.addEventListener("click", () => {
        list = list.filter((f) => !dups.has(f));
        render();
        upload.focus();
      });
      cancel.addEventListener("click", () => finish(null));
      window.addEventListener("keydown", onKey, true);
      render();
      upload.focus();
    });
  };
})();
