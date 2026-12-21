// The on-page progress box: "Uploading 3 of 8: invoice.pdf", with a
// Cancel button. Turned off with "Show upload progress" in settings,
// except for big batches, which always show it so they can be cancelled.

(function () {
  let panel = null;

  function on(total) {
    return SU.ui && (SU.settings.showProgress || total >= SU.BIG_BATCH);
  }

  // Shows the box (once) for this upload, with a Cancel button.
  function show(text, ctx) {
    if (!panel) panel = SU.ui.panel(text, ctx ? () => (ctx.cancelled = true) : null);
    else panel.set(text);
  }

  SU.progress = {
    preparing(n, total, ctx) {
      if (!on(total)) return;
      show(`Preparing ${n} of ${total} files…`, ctx);
    },

    start(total, ctx) {
      if (!on(total)) return;
      show(`Getting ready to upload ${total} files…`, ctx);
    },

    update(n, total, name, ctx) {
      if (!on(total)) return;
      show(`Uploading ${n} of ${total}: ${name}`, ctx);
    },

    video(percent, name, ctx) {
      if (!SU.ui) return;
      show(`Shrinking ${name}: ${percent}%`, ctx);
    },

    stop() {
      if (panel) panel.remove();
      panel = null;
    },

    finished(count) {
      this.stop();
      // A single file needs no message; the site shows it.
      if (!SU.ui || !SU.settings.showProgress || count < 2) return;
      SU.ui.toast(`Added all ${count} files.`, 4000);
    },
  };
})();
