// SuperUploader's on-page message box. It lives in its own shadow DOM so
// the site's styles can't change it and it can't change the site.
// Plain Chrome look: system font, Chrome's light and dark colors.

(function () {
  let root = null;
  let stack = null;

  const CSS = `
    :host { all: initial; }
    .stack {
      position: fixed; right: 16px; bottom: 16px; z-index: 2147483647;
      display: flex; flex-direction: column; gap: 8px; width: 320px;
      font: 13px/1.4 system-ui, "Segoe UI", Roboto, sans-serif;
    }
    .box {
      background: #ffffff; color: #1f1f1f;
      border: 1px solid #dadce0; border-radius: 8px;
      box-shadow: 0 2px 6px rgba(0,0,0,.2);
      padding: 12px 14px;
    }
    .title { font-weight: 600; margin-bottom: 2px; }
    .buttons { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 8px; margin-top: 10px; }
    button {
      font: inherit; font-weight: 500; cursor: pointer;
      background: transparent; color: #0b57d0;
      border: 1px solid #c4c7c5; border-radius: 4px; padding: 5px 12px;
    }
    button:hover { background: rgba(11,87,208,.06); }
    button:focus-visible { outline: 2px solid #0b57d0; outline-offset: 1px; }
    @media (prefers-color-scheme: dark) {
      .box { background: #292a2d; color: #e8eaed; border-color: #3c4043; }
      button { color: #8ab4f8; border-color: #5f6368; }
      button:hover { background: rgba(138,180,248,.08); }
      button:focus-visible { outline-color: #8ab4f8; }
    }
  `;

  function ensure() {
    if (stack && stack.isConnected) return;
    const host = document.createElement("superuploader-ui");
    root = host.attachShadow({ mode: "closed" });
    root.innerHTML = `<style>${CSS}</style><div class="stack" role="status" aria-live="polite"></div>`;
    stack = root.querySelector(".stack");
    (document.body || document.documentElement).appendChild(host);
  }

  function box(text, title) {
    ensure();
    const el = document.createElement("div");
    el.className = "box";
    if (title) {
      const t = document.createElement("div");
      t.className = "title";
      t.textContent = title;
      el.appendChild(t);
    }
    const msg = document.createElement("div");
    msg.className = "msg";
    msg.textContent = text;
    el.appendChild(msg);
    stack.appendChild(el);
    return el;
  }

  SU.ui = {
    // A message that disappears on its own.
    toast(text, ms = 6000) {
      const el = box(text, "SuperUploader");
      setTimeout(() => el.remove(), ms);
      return el;
    },

    // A message with buttons. Resolves with the chosen button's key.
    // buttons: [{ key, label }]. Esc picks the last button.
    ask(text, buttons) {
      return new Promise((resolve) => {
        const el = box(text, "SuperUploader");
        const row = document.createElement("div");
        row.className = "buttons";
        function choose(key) {
          window.removeEventListener("keydown", onKey, true);
          el.remove();
          resolve(key);
        }
        function onKey(e) {
          if (e.key === "Escape") {
            e.stopPropagation();
            choose(buttons[buttons.length - 1].key);
          }
        }
        for (const b of buttons) {
          const btn = document.createElement("button");
          btn.textContent = b.label;
          btn.addEventListener("click", () => choose(b.key));
          row.appendChild(btn);
        }
        el.appendChild(row);
        window.addEventListener("keydown", onKey, true);
        row.firstChild.focus();
      });
    },

    // A message box that stays until removed; its text can be changed.
    panel(text) {
      const el = box(text, "SuperUploader");
      return {
        set(t) { el.querySelector(".msg").textContent = t; },
        remove() { el.remove(); },
      };
    },
  };

  // Asks a question that can be answered "Yes to all" for the rest of
  // this upload. Returns true (yes) or false (skip).
  SU.askEach = async function (ctx, key, text) {
    if (ctx.answers[key] === "all") return true;
    const answer = await SU.ui.ask(text, [
      { key: "yes", label: "Yes" },
      { key: "all", label: "Yes to all" },
      { key: "skip", label: "Skip" },
    ]);
    if (answer === "all") ctx.answers[key] = "all";
    return answer !== "skip";
  };
})();
