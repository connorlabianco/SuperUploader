// Finds the upload boxes on a page, names them the way the page does
// ("Resume", "Cover letter"), and finds where each one is on screen.
// Used by the drop target and the SuperUpload button to send files to the
// box the person chose.

(function () {
  // Elements that may hold a shadow root (custom elements aside).
  const HOSTS = new Set(["article", "aside", "blockquote", "body", "div", "footer", "h1", "h2", "h3", "h4", "h5", "h6", "header", "main", "nav", "p", "section", "span"]);

  // Containers that usually hold one field (as in detect.js).
  const GROUP = 'section, fieldset, [role="group"], [role="region"], .form-group, .form-field';

  function fileInputs(node = document, out = []) {
    for (const el of node.querySelectorAll('input[type="file"]')) out.push(el);
    for (const el of node.querySelectorAll("*")) {
      if (!el.shadowRoot && !el.localName.includes("-") && !HOSTS.has(el.localName)) continue; // can't hold a shadow root
      if (el.localName.startsWith("superuploader-")) continue; // SuperUploader's own windows
      let sr = el.shadowRoot;
      if (!sr && chrome.dom && chrome.dom.openOrClosedShadowRoot) {
        try { sr = chrome.dom.openOrClosedShadowRoot(el); } catch { sr = null; }
      }
      if (sr) fileInputs(sr, out);
    }
    return out;
  }

  const usable = (input) => !input.disabled && !input.webkitdirectory && input.isConnected && !input.dataset.suOwn;

  function shown(el) {
    if (!el || !el.getBoundingClientRect) return false;
    const r = el.getBoundingClientRect();
    if (r.width < 8 || r.height < 8) return false;
    const s = getComputedStyle(el);
    return s.visibility !== "hidden" && s.display !== "none";
  }

  const clean = (t) =>
    (t || "")
      .replace(/\s+/g, " ")
      .replace(/\(?\brequired\b\)?|\*/gi, "")
      .replace(/[:\s]+$/, "")
      .trim();

  // Instructions rather than a name ("Drag a file here or browse").
  const INSTRUCTION = /^(choose|browse|select|upload|drag|drop|click|tap|attach|add)\b|\b(drag|drop) (a |your )?(file|files|here)\b|\bbrowse\b|\bno file chosen\b/i;

  const short = (t) => (t.length > 40 ? t.slice(0, 39).trimEnd() + "…" : t);

  // Text of an element without the text of any upload box or button inside
  // it ("Resume Choose file No file chosen" becomes "Resume").
  function ownText(el) {
    const copy = el.cloneNode(true);
    for (const x of copy.querySelectorAll("input, button, select, textarea, [role=button], script, style")) x.remove();
    return clean(copy.textContent);
  }

  const HEADING = "label, legend, h1, h2, h3, h4, h5, h6, [class*=label i], [class*=title i], strong, b";

  // What the page calls this upload box.
  function nameOf(input) {
    const tries = [];
    if (input.labels) for (const l of input.labels) tries.push(ownText(l));
    const by = input.getAttribute("aria-labelledby");
    if (by) {
      const r = input.getRootNode();
      tries.push(clean(by.split(/\s+/).map((id) => (r.getElementById ? r.getElementById(id) : document.getElementById(id))).filter(Boolean).map((e) => e.textContent).join(" ")));
    }
    tries.push(clean(input.getAttribute("aria-label")), clean(input.title));
    const fieldset = input.closest("fieldset");
    if (fieldset && fieldset.querySelector("legend")) tries.push(ownText(fieldset.querySelector("legend")));
    // The nearest heading or label before the box, a few levels up.
    let el = input;
    const named = () => tries.some((t) => t && !INSTRUCTION.test(t));
    for (let i = 0; i < 5 && el && !named(); i++) {
      const parent = el.parentElement || (el.getRootNode() && el.getRootNode().host);
      if (!parent) break;
      const before = [...parent.querySelectorAll(HEADING)].filter(
        (h) => !h.contains(input) && h.compareDocumentPosition(input) & Node.DOCUMENT_POSITION_FOLLOWING
      );
      for (const h of before.reverse()) {
        const t = ownText(h);
        if (t && t.length <= 60 && !INSTRUCTION.test(t)) {
          tries.push(t);
          break;
        }
      }
      el = parent;
    }
    tries.push(clean(input.name).replace(/[_\-[\]]+/g, " "));
    const found = tries.find((t) => t && t.length >= 2 && !INSTRUCTION.test(t));
    if (found) return short(found.charAt(0).toUpperCase() + found.slice(1));
    const accept = input.accept || "";
    if (/image/.test(accept)) return "Images";
    if (/pdf/.test(accept)) return "PDF";
    if (/video/.test(accept)) return "Videos";
    return "Files";
  }

  // Where the box is on screen: the input itself when it can be seen,
  // else its label, else the nearest container that isn't most of the page.
  function anchorOf(input) {
    if (shown(input) && getComputedStyle(input).opacity !== "0") return input;
    if (input.labels) for (const l of input.labels) if (shown(l)) return l;
    const area = innerWidth * innerHeight;
    let el = input;
    for (let i = 0; i < 5; i++) {
      el = el.parentElement || (el.getRootNode() && el.getRootNode().host);
      if (!el || el === document.body || el === document.documentElement) return null;
      if (shown(el)) {
        const r = el.getBoundingClientRect();
        return r.width * r.height < area * 0.5 ? el : null;
      }
    }
    return null;
  }

  // The upload boxes on the page, in page order. Inputs in the same field
  // (one container, same accepted types) count as one box: SuperUploader
  // spreads files over them itself.
  SU.uploadBoxes = function () {
    const boxes = [];
    for (const input of fileInputs().filter(usable)) {
      const group = input.closest(GROUP);
      const same = group && boxes.find((b) => b.group === group && (b.input.accept || "") === (input.accept || ""));
      if (same) {
        if (input.multiple && !same.input.multiple) same.input = input;
        continue;
      }
      boxes.push({ input, group, name: nameOf(input), anchor: anchorOf(input) });
    }
    // Two boxes with the same name get numbers.
    const seen = {};
    for (const b of boxes) seen[b.name] = (seen[b.name] || 0) + 1;
    const count = {};
    for (const b of boxes) if (seen[b.name] > 1) b.name = `${b.name} ${(count[b.name] = (count[b.name] || 0) + 1)}`;
    return boxes;
  };

  SU.hasUploadBox = () => fileInputs().some(usable);
})();
