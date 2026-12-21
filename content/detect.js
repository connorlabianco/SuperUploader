// Finds a site's "Add another file" button, and works out when the site
// has finished with one file and is ready for the next.

(function () {
  // Button text that means "add another file".
  const ADD = new RegExp(
    [
      "\\b(add|attach|upload|choose|select|browse)\\s+(an?\\s+)?(another|more|additional|extra|new)\\b",
      "\\banother\\s+(file|document|attachment|photo|image|upload)",
      "\\badd\\s+(a\\s+)?(file|document|attachment|photo|image)s?\\b",
      // "+ Add" alone is not enough: it is often a button that opens a modal.
      "^\\s*\\+\\s*add\\s+(file|attachment|document|photo|image)s?\\s*$",
    ].join("|"),
    "i"
  );
  // Text that means it's definitely not an add button. The commerce and
  // profile words catch "Add file to cart" and "Upload new avatar", which
  // match the add pattern but do something else entirely.
  const NOT = /\b(remove|delete|cancel|clear|submit|send|save|next|continue|finish|cart|basket|checkout|buy|shop|order|avatar|profile|logo|banner|ticket)\b/i;

  // Containers that usually hold one field. A button only belongs to an
  // upload box when it sits in the same one (for example, the same section).
  // (Not table rows or list items: sites like Canvas put each file box in
  // its own row, with "Add Another File" below the list.)
  const GROUP =
    'section, fieldset, [role="group"], [role="region"], .form-group, .form-field';

  const CANDIDATES =
    'button, a, label, [role="button"], input[type="button"], input[type="submit"]';

  function labelOf(el) {
    return [el.innerText, el.value, el.getAttribute("aria-label"), el.title]
      .filter(Boolean)
      .join(" ")
      .trim();
  }

  // How many steps up the page structure until two elements share a parent.
  function distance(a, b) {
    const up = [];
    for (let n = a; n; n = n.parentElement) up.push(n);
    let steps = 0;
    for (let n = b; n; n = n.parentElement, steps++) {
      const i = up.indexOf(n);
      if (i !== -1) return i + steps;
    }
    return Infinity;
  }

  // Is `el` part of the same field as `input`? If the field has a container,
  // `el` must be inside it. Otherwise it must be close by.
  SU.sameGroup = function (input, el) {
    const group = input.closest(GROUP);
    if (group) return group.contains(el);
    return distance(input, el) <= 6;
  };

  // Element saved with "Teach this site", if any.
  function taughtButton() {
    const taught = SU.settings.taughtSites[location.hostname];
    if (!taught) return null;
    let el = null;
    try {
      el = document.querySelector(taught.selector);
    } catch {}
    if (el && SU.isVisible(el)) return el;
    // Fall back to matching the button's text.
    return (
      [...document.querySelectorAll(CANDIDATES)].find(
        (c) => SU.isVisible(c) && labelOf(c) === taught.text
      ) || null
    );
  }

  // Returns the best "add another file" button for this upload box, or null.
  SU.findAddAnother = function (input) {
    const taught = taughtButton();
    if (taught) return taught;

    let best = null;
    let bestDist = Infinity;
    for (const el of document.querySelectorAll(CANDIDATES)) {
      if (!SU.isVisible(el) || el.disabled) continue;
      // A label for this same upload box would just replace its file.
      if (el.tagName === "LABEL" && el.control === input) continue;
      const text = labelOf(el);
      if (!text || text.length > 60 || NOT.test(text) || !ADD.test(text)) continue;
      // A button in another section belongs to that section's upload box.
      if (!SU.sameGroup(input, el)) continue;
      const d = distance(el, input);
      if (d < bestDist) {
        best = el;
        bestDist = d;
      }
    }
    return bestDist <= 12 ? best : null;
  };

  // Does this progress bar or spinner show an upload in progress?
  function isBusy(el) {
    if (el.getAttribute("aria-busy") === "true") return true;
    if (el.tagName === "PROGRESS") return !el.hasAttribute("value") || el.value < el.max;
    const now = el.getAttribute("aria-valuenow");
    if (now === null) return true; // spinning, no percentage
    return +now < +(el.getAttribute("aria-valuemax") || 100);
  }

  // Busy indicators already on the page before an upload starts (a permanent
  // header spinner, say). They don't count as the site working on a file.
  SU.busySnapshot = function () {
    const out = new Set();
    for (const el of document.querySelectorAll('progress, [role="progressbar"], [aria-busy="true"]')) {
      if (SU.isVisible(el) && isBusy(el)) out.add(el);
    }
    return out;
  };

  // Is the page showing an upload in progress?
  function busy(ignore) {
    for (const el of document.querySelectorAll(
      'progress, [role="progressbar"], [aria-busy="true"]'
    )) {
      if (!SU.isVisible(el) || (ignore && ignore.has(el))) continue;
      if (isBusy(el)) return true;
    }
    return false;
  }

  // Resolves once the page has stopped changing for `quietMs`.
  function quiet(quietMs, maxMs) {
    return new Promise((resolve) => {
      let timer = setTimeout(done, quietMs);
      const stop = setTimeout(done, maxMs);
      const obs = new MutationObserver(() => {
        clearTimeout(timer);
        timer = setTimeout(done, quietMs);
      });
      obs.observe(document.documentElement, {
        childList: true,
        subtree: true,
        attributes: true,
        characterData: true,
      });
      function done() {
        obs.disconnect();
        clearTimeout(timer);
        clearTimeout(stop);
        resolve();
      }
    });
  }

  // Waits until the site looks ready for the next file:
  // the user's chosen pause, no progress bars, and the page settled.
  SU.waitReady = async function (ignore) {
    await SU.sleep(SU.settings.waitBetweenMs);
    const start = Date.now();
    while (Date.now() - start < 60000) {
      if (!busy(ignore)) {
        await quiet(400, 3000);
        if (!busy(ignore)) return;
      }
      await SU.sleep(300);
    }
  };
})();
