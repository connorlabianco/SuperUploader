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

      // Design C: the button opens a picker. Block it and use that box, but
      // only a picker in the button's own section. Anything else (another
      // box, an avatar picker elsewhere on the page) is left alone.
      SU.claimNextInput = (input, e) => {
        if (!SU.sameGroup(button, input) && !button.contains(input)) return false;
        e.preventDefault();
        e.stopImmediatePropagation();
        finish(input);
        return true;
      };

      // Design B: a new, empty upload box appears in the button's section.
      const obs = new MutationObserver(() => {
        const fresh = [...document.querySelectorAll('input[type="file"]')].find(
          (el) => !before.has(el) && el.files.length === 0 && SU.sameGroup(button, el)
        );
        if (fresh) finish(fresh);
      });
      obs.observe(document.documentElement, { childList: true, subtree: true });

      const timer = setTimeout(() => {
        // An existing empty box in the same section may have been revealed instead.
        const revealed = [...document.querySelectorAll('input[type="file"]')].find(
          (el) => el !== previous && el.files.length === 0 && before.has(el) &&
            SU.sameGroup(button, el) &&
            (SU.isVisible(el) || SU.isVisible(el.closest("label, div")))
        );
        finish(revealed || null);
      }, 4000);

      button.click();
    });
  }

  function swapsFiles(input) {
    return input.classList.contains("filepond--browser") || !!input.closest(".filepond--root");
  }

  // Finds where the next file should go, or null if the site has no way
  // to take another file.
  async function nextInput(current, home, name) {
    // Design A: the site emptied the box it just read. Not when the site
    // has disabled the box (it has stopped taking files), and not for
    // libraries like FilePond that keep one file per box and swap it for
    // the next: each file would be uploaded and then removed again.
    if (current.isConnected && current.files.length === 0 &&
        !current.matches(":disabled") && !swapsFiles(current)) return current;

    // The site re-rendered the box and replaced the element (React does
    // this when an input's key changes). Use the new empty box in the same
    // place, with the same name if it has one.
    if (!current.isConnected && home && home.isConnected) {
      const replacement = [...home.querySelectorAll('input[type="file"]')].find(
        (el) => (!name || el.name === name) && el.files.length === 0 && !el.matches(":disabled")
      );
      if (replacement) return replacement;
    }

    const ref = current.isConnected ? current : home;
    if (!ref || !ref.isConnected) return null;
    let button = SU.findAddAnother(ref);
    // Some sites show the button only once the upload has finished, a
    // moment after the progress bar goes.
    for (let waited = 0; !button && waited < 4000; waited += 250) {
      await SU.sleep(250);
      button = SU.findAddAnother(ref);
    }
    if (!button) return null;
    return openNextInput(button, current);
  }

  SU.uploadOneByOne = async function (input, files, ctx) {
    const total = files.length;
    if (SU.progress) SU.progress.start(total, ctx);

    // Spinners that were already running before the upload started are
    // ignored, so a page with a permanent spinner doesn't stall every file.
    const idle = SU.busySnapshot();
    const name = input.name;

    let current = input;
    let home = input.parentElement;
    for (let i = 0; i < total; i++) {
      if (i > 0) {
        await SU.waitReady(idle);
        if (ctx.cancelled) {
          if (SU.progress) SU.progress.stop();
          SU.say(`Cancelled. ${i} of ${total} files were added.`);
          return;
        }
        const next = await nextInput(current, home, name);
        if (!next) {
          if (SU.progress) SU.progress.stop();
          if (i === 1 && SU.onlyOneFile) return SU.onlyOneFile(current, files, ctx);
          SU.say(
            `Couldn't find a place for the next file, so ${total - i} of ${total} files weren't added.`
          );
          return;
        }
        current = next;
        home = current.parentElement || home;
      }
      if (SU.progress) SU.progress.update(i + 1, total, files[i].name, ctx);
      SU.setFiles(current, [files[i]]);
      ctx.delivered = i + 1;
    }
    await SU.waitReady(idle);
    if (SU.progress) SU.progress.finished(total);
  };
})();
