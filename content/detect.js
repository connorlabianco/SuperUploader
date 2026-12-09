// Finds a site's "Add another file" button.

(function () {
  // Button text that means "add another file".
  const ADD = new RegExp(
    [
      "\\b(add|attach|upload|choose|select|browse)\\s+(an?\\s+)?(another|more|additional|extra|new)\\b",
      "\\banother\\s+(file|document|attachment|photo|image|upload)",
      "\\badd\\s+(a\\s+)?(file|document|attachment|photo|image)s?\\b",
      "^\\s*\\+\\s*(add)?\\s*(file|attachment|document|photo|image)?s?\\s*$",
    ].join("|"),
    "i"
  );
  // Text that means it's definitely not an add button.
  const NOT = /\b(remove|delete|cancel|clear|submit|send|save|next|continue|finish)\b/i;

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

  // Returns the best "add another file" button for this upload box, or null.
  SU.findAddAnother = function (input) {
    let best = null;
    let bestDist = Infinity;
    for (const el of document.querySelectorAll(CANDIDATES)) {
      if (!SU.isVisible(el) || el.disabled) continue;
      // A label for this same upload box would just replace its file.
      if (el.tagName === "LABEL" && el.control === input) continue;
      const text = labelOf(el);
      if (!text || text.length > 60 || NOT.test(text) || !ADD.test(text)) continue;
      const d = distance(el, input);
      if (d < bestDist) {
        best = el;
        bestDist = d;
      }
    }
    return bestDist <= 12 ? best : null;
  };
})();
