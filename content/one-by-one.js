// Uploads files one at a time on sites that take one file per upload box.
// Handles the three common designs:
//   A. The site empties the upload box after each file, ready for the next.
//   B. An "Add another file" button adds a new upload box.
//   C. An "Add another file" button opens a file picker. SuperUploader stops
//      the picker from opening and fills in the file itself.

(function () {
  // Waits for the site's next upload box after clicking its add button.
  function openNextInput(button, previous) {
    return new Promise((resolve) => {
      const before = new Set(document.querySelectorAll('input[type="file"]'));
      let finished = false;

      function finish(input) {
        if (finished) return;
        finished = true;
        obs.disconnect();
        clearTimeout(timer);
        SU.claimNextInput = null;
        resolve(input);
      }

      // Design C: the button opens a picker. Block it and use that box.
      SU.claimNextInput = (input, e) => {
        e.preventDefault();
        e.stopImmediatePropagation();
        finish(input);
        return true;
      };

      // Design B: a new, empty upload box appears.
      const obs = new MutationObserver(() => {
        const fresh = [...document.querySelectorAll('input[type="file"]')].find(
          (el) => !before.has(el) && el.files.length === 0
        );
        if (fresh) finish(fresh);
      });
      obs.observe(document.documentElement, { childList: true, subtree: true });

      const timer = setTimeout(() => {
        // An existing empty box may have been revealed instead.
        const revealed = [...document.querySelectorAll('input[type="file"]')].find(
          (el) => el !== previous && el.files.length === 0 && before.has(el) &&
            (SU.isVisible(el) || SU.isVisible(el.closest("label, div")))
        );
        finish(revealed || null);
      }, 4000);

      button.click();
    });
  }

  // Finds where the next file should go, or null if the site has no way
  // to take another file.
  async function nextInput(input) {
    // Design A: the site emptied the box it just read.
    if (input.isConnected && input.files.length === 0) return input;
    const button = SU.findAddAnother(input);
    if (!button) return null;
    return openNextInput(button, input);
  }

  SU.uploadOneByOne = async function (input, files, ctx) {
    const total = files.length;
    if (SU.progress) SU.progress.start(total);

    let current = input;
    for (let i = 0; i < total; i++) {
      if (i > 0) {
        await SU.waitReady();
        const next = await nextInput(current);
        if (!next) {
          if (SU.progress) SU.progress.stop();
          if (i === 1 && SU.onlyOneFile) return SU.onlyOneFile(current, files, ctx);
          SU.say(
            `Couldn't find a place for the next file, so ${total - i} of ${total} files weren't added.`
          );
          return;
        }
        current = next;
      }
      if (SU.progress) SU.progress.update(i + 1, total, files[i].name);
      SU.setFiles(current, [files[i]]);
    }
    await SU.waitReady();
    if (SU.progress) SU.progress.finished(total);
  };
})();
