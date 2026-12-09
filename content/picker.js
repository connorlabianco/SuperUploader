// Catches file pickers on any page.
// 1. When an upload box is clicked, it's allowed to select multiple files.
// 2. When files are picked, SuperUploader takes over: it prepares the files
//    and then hands them to the site the way the site expects.

(function () {
  // The real element that was clicked, even inside open shadow DOM.
  const realTarget = (e) => (e.composedPath ? e.composedPath()[0] : e.target);

  function onClick(e) {
    const input = realTarget(e);
    if (!SU.isFileInput(input) || SU.dispatching) return;

    // One-by-one uploads wait for the site's next upload box (see one-by-one.js).
    if (SU.claimNextInput && SU.claimNextInput(input, e)) return;

    if (!SU.isOn()) return;

    // Remember what the site originally allowed, then allow multiple files.
    if (!input.dataset.suMultiple) input.dataset.suMultiple = input.multiple ? "1" : "0";
    input.multiple = true;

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
    if (SU.prepareFiles) files = SU.prepareFiles(files, ctx);
    if (files.length === 0) {
      input.value = "";
      return;
    }
    try {
      const zip = SU.decideZip ? await SU.decideZip(files, ctx) : false;
      if (zip) ctx.zipping = true;
      let list = await SU.runProcessors(files, ctx);
      if (zip && list.length) list = [await SU.makeZip(list, ctx)];
      await SU.deliver(input, list, ctx);
    } catch (err) {
      console.error("[SuperUploader]", err);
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
      if (SU.progress) SU.progress.finished(files.length);
      return;
    }
    // The site takes one file per upload box.
    if (SU.uploadOneByOne) return SU.uploadOneByOne(input, files, ctx);
    SU.setFiles(input, files.slice(0, 1));
    SU.say(`This upload box takes one file, so only ${files[0].name} was added.`);
  };
})();
