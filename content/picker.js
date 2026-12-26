// Catches file pickers on any page.
// 1. When an upload box is clicked, it's allowed to select multiple files.
// 2. When files are picked, SuperUploader takes over: it prepares the files
//    and then hands them to the site the way the site expects.

(function () {
  // The real element that was clicked, even inside open shadow DOM.
  const realTarget = (e) => (e.composedPath ? e.composedPath()[0] : e.target);

  // Upload boxes inside "closed" web components are hidden from pages and
  // from the window's listeners. Chrome lets extensions reach those
  // components, so when a click passes through one, SuperUploader listens
  // inside it too. (Added during the click's way down, so it hears this
  // same click.)
  const watchedRoots = new WeakSet();
  function watchClosedRoots(e) {
    if (!chrome.dom || !chrome.dom.openOrClosedShadowRoot) return;
    for (const node of e.composedPath()) {
      if (!(node instanceof Element) || node.shadowRoot) continue; // open: already visible
      const root = chrome.dom.openOrClosedShadowRoot(node);
      if (!root || watchedRoots.has(root)) continue;
      watchedRoots.add(root);
      root.addEventListener("click", onClick, true);
      root.addEventListener("input", onInputEvent, true);
      root.addEventListener("change", onChange, true);
      root.addEventListener("cancel", onCancel, true);
    }
  }

  function onClick(e) {
    watchClosedRoots(e);
    const input = realTarget(e);
    if (!SU.isFileInput(input) || SU.dispatching || input.dataset.suOwn) return;

    // One-by-one uploads wait for the site's next upload box (see one-by-one.js).
    if (SU.claimNextInput && SU.claimNextInput(input, e)) return;

    if (!SU.isOn()) return;

    // The site made this box for picking folders. Leave it alone so the
    // site keeps each file's folder path.
    if (input.webkitdirectory && !input.dataset.suFolder) return;

    // Remember what the site originally allowed, then allow multiple files.
    if (!input.dataset.suMultiple) input.dataset.suMultiple = input.multiple ? "1" : "0";
    input.multiple = true;

    // A "change" event doesn't cross a shadow root's edge, so the window
    // listener never sees a change from a box inside one. Listen on the box
    // itself (capture, so it runs before the site's own listeners).
    if (input.getRootNode() !== document && !input.dataset.suShadow) {
      input.dataset.suShadow = "1";
      input.addEventListener("change", onChange, true);
    }

    if (SU.onPickerOpen) SU.onPickerOpen(input, e);
  }

  // Puts the upload box back the way the site made it.
  function restore(input) {
    if (input.dataset.suMultiple) input.multiple = input.dataset.suMultiple === "1";
    if (SU.onPickerClose) SU.onPickerClose(input);
  }

  // Is this a pick SuperUploader should handle?
  function ours(e) {
    const input = realTarget(e);
    return (
      SU.isFileInput(input) &&
      !SU.dispatching &&
      input.dataset.suMultiple !== undefined &&
      SU.isOn()
    );
  }

  // Browsers fire "input" then "change" when files are picked.
  // Hide both from the site; SuperUploader fires its own once ready.
  function onInputEvent(e) {
    if (ours(e)) e.stopImmediatePropagation();
  }

  function onChange(e) {
    if (!ours(e)) return;
    e.stopImmediatePropagation();
    const input = realTarget(e);
    const files = [...input.files];
    const origMultiple = input.dataset.suMultiple === "1";
    restore(input);
    if (files.length === 0) return;
    SU.handlePick(input, files, { origMultiple });
  }

  function onCancel(e) {
    const input = realTarget(e);
    if (SU.isFileInput(input)) restore(input);
  }

  window.addEventListener("click", onClick, true);
  window.addEventListener("input", onInputEvent, true);
  window.addEventListener("change", onChange, true);
  window.addEventListener("cancel", onCancel, true);

  // Handles files picked (or dropped) into an upload box.
  SU.handlePick = async function (input, files, opts = {}) {
    const origMultiple = opts.origMultiple ?? input.multiple;
    const ctx = SU.makeContext(input, { origMultiple, ...opts });
    if (SU.prepareFiles) files = await SU.prepareFiles(files, ctx);
    if (files.length === 0) {
      input.value = "";
      return;
    }
    try {
      // Too many files for the site, or a big folder: ask first.
      if (SU.checkFileCount) {
        const answer = await SU.checkFileCount(files, ctx, input);
        if (!answer) {
          input.value = "";
          return;
        }
        files = answer.files;
      }
      // A folder dropped on an upload box is zipped only when "Zip dropped
      // folders" is on (otherwise it never reaches here).
      let zip;
      if (ctx.forceZip) zip = Boolean(SU.makeZip);
      else if (opts.folderDrop) zip = Boolean(SU.settings.zipDroppedFolders && SU.makeZip);
      else if (SU.review) {
        // Several files: show the review list (remove files, zip, cancel).
        const answer = await SU.review(files, ctx);
        if (!answer) {
          input.value = "";
          return;
        }
        files = answer.files;
        zip = answer.zip;
        if (!files.length) {
          input.value = "";
          return;
        }
      } else zip = false;
      if (zip) ctx.zipping = true;
      let list = await SU.runProcessors(files, ctx);
      if (zip && list.length) list = [await SU.makeZip(list, ctx)];
      await SU.deliver(input, list, ctx);
    } catch (err) {
      if (SU.progress) SU.progress.stop();
      if (err === SU.CANCELLED) {
        if (!ctx.delivered) input.value = "";
        SU.say(ctx.delivered
          ? `Cancelled. ${ctx.delivered} of ${files.length} files were added.`
          : "Upload cancelled. No files were added.");
        return;
      }
      console.error("[SuperUploader]", err);
      // Never send files twice: if some already went in, stop there.
      if (ctx.delivered) {
        SU.say("Something went wrong, so the remaining files weren't added.");
        return;
      }
      SU.say("Something went wrong, so your files were added unchanged.");
      SU.setFiles(input, origMultiple ? files : files.slice(0, 1));
    }
  };

  // Hands prepared files to the upload box.
  SU.deliver = async function (input, files, ctx) {
    if (files.length === 0) {
      input.value = "";
      return;
    }
    if (ctx.origMultiple || files.length === 1) {
      SU.setFiles(input, files);
      ctx.delivered = files.length;
      if (SU.progress) SU.progress.finished(files.length);
      return;
    }
    // The site takes one file per upload box.
    if (SU.uploadOneByOne) return SU.uploadOneByOne(input, files, ctx);
    SU.setFiles(input, files.slice(0, 1));
    SU.say(`This upload box takes one file, so only ${files[0].name} was added.`);
  };
})();
