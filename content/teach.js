// "Teach this site": the user clicks the site's "add another file" button
// once, and SuperUploader remembers it for that site.

(function () {
  if (window !== window.top) return; // only the main page listens

  // A CSS selector that finds this element again.
  function selectorFor(el) {
    if (el.id && !/\d{3,}/.test(el.id) && document.querySelectorAll("#" + CSS.escape(el.id)).length === 1) {
      return "#" + CSS.escape(el.id);
    }
    const parts = [];
    for (let n = el; n && n !== document.body && parts.length < 6; n = n.parentElement) {
      let part = n.tagName.toLowerCase();
      if (n.id && !/\d{3,}/.test(n.id)) {
        parts.unshift("#" + CSS.escape(n.id));
        break;
      }
      const same = [...n.parentElement.children].filter((c) => c.tagName === n.tagName);
      if (same.length > 1) part += `:nth-of-type(${same.indexOf(n) + 1})`;
      parts.unshift(part);
    }
    return parts.join(" > ");
  }

  function start() {
    let hovered = null;
    let oldOutline = "";
    const note = SU.ui.panel("Click the site's \"add another file\" button. Press Esc to cancel.");

    function highlight(el) {
      if (hovered) hovered.style.outline = oldOutline;
      hovered = el;
      oldOutline = el ? el.style.outline : "";
      if (el) el.style.outline = "2px solid #1a73e8";
    }
    function stop() {
      highlight(null);
      note.remove();
      window.removeEventListener("mouseover", onOver, true);
      window.removeEventListener("click", onClick, true);
      window.removeEventListener("keydown", onKey, true);
    }
    function target(e) {
      const el = e.composedPath()[0];
      return el instanceof Element
        ? el.closest('button, a, label, [role="button"], input') || el
        : null;
    }
    function onOver(e) {
      highlight(target(e));
    }
    async function onClick(e) {
      e.preventDefault();
      e.stopImmediatePropagation();
      const el = target(e);
      stop();
      if (!el) return;
      const text = [el.innerText, el.value, el.getAttribute("aria-label"), el.title]
        .filter(Boolean).join(" ").trim();
      const taught = { ...SU.settings.taughtSites, [location.hostname]: { selector: selectorFor(el), text } };
      await suSaveSettings({ taughtSites: taught });
      SU.ui.toast(`Got it. SuperUploader will use "${text || "that button"}" to add more files on this site.`);
    }
    function onKey(e) {
      if (e.key === "Escape") {
        e.stopImmediatePropagation();
        stop();
      }
    }
    window.addEventListener("mouseover", onOver, true);
    window.addEventListener("click", onClick, true);
    window.addEventListener("keydown", onKey, true);
  }

  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (msg.type !== "su-teach") return;
    start();
    sendResponse({ started: true });
  });
})();
