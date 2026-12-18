// The on-page progress box: "Uploading 3 of 8: invoice.pdf".
// Turned off with "Show upload progress" in settings.

(function () {
  let panel = null;

  function on() {
    return SU.settings.showProgress && SU.ui;
  }

  SU.progress = {
    start(total) {
      if (!on()) return;
      this.stop();
      panel = SU.ui.panel(`Getting ready to upload ${total} files…`);
    },

    update(n, total, name) {
      if (!on()) return;
      if (!panel) panel = SU.ui.panel("");
      panel.set(`Uploading ${n} of ${total}: ${name}`);
    },

    stop() {
      if (panel) panel.remove();
      panel = null;
    },

    finished(count) {
      this.stop();
      // A single file needs no message; the site shows it.
      if (!on() || count < 2) return;
      SU.ui.toast(`Added all ${count} files.`, 4000);
    },
  };
})();
