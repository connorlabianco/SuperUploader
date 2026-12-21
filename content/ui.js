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
      box-sizing: border-box;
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
    .box.wide { width: 380px; margin-left: -60px; }
    .list { list-style: none; margin: 8px 0 0; padding: 0; max-height: 280px; overflow-y: auto;
            border-top: 1px solid #e0e0e0; border-bottom: 1px solid #e0e0e0; }
    .item { display: flex; align-items: center; gap: 8px; padding: 5px 0; }
    .item + .item { border-top: 1px solid #f1f3f4; }
    .thumb { width: 36px; height: 36px; flex: none; border-radius: 4px; object-fit: cover; background: #f1f3f4; }
    .kind { display: flex; align-items: center; justify-content: center; box-sizing: border-box;
            font-size: 10px; font-weight: 600; color: #444746; border: 1px solid #dadce0; background: #f8f9fa; }
    .name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .meta { color: #5f6368; font-size: 12px; }
    .flag { color: #8a5a00; background: #fef7e0; border-radius: 3px; padding: 0 4px; font-size: 11px; margin-left: 4px; }
    .warn { color: #8a5a00; margin-top: 6px; }
    .remove { border: none; padding: 2px 6px; color: #5f6368; font-size: 16px; line-height: 1; }
    @media (prefers-color-scheme: dark) {
      .box { background: #292a2d; color: #e8eaed; border-color: #3c4043; }
      .list { border-color: #3c4043; }
      .item + .item { border-color: #35363a; }
      .thumb { background: #3c4043; }
      .kind { color: #c4c7c5; border-color: #5f6368; background: #303134; }
      .meta, .remove { color: #9aa0a6; }
      .flag, .warn { color: #fdd663; background: transparent; }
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
    // buttons: [{ key, label }]. The first button has focus, so Enter picks
    // it. Esc picks `cancelKey` (the last button unless given).
    ask(text, buttons, cancelKey = buttons[buttons.length - 1].key) {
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
            choose(cancelKey);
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

    // An empty box for custom content (the review list). Returns the box.
    dialog(title, wide) {
      const el = box("", title);
      el.querySelector(".msg").remove();
      if (wide) el.classList.add("wide");
      el.setAttribute("role", "dialog");
      el.setAttribute("aria-label", title);
      return el;
    },

    // A message box that stays until removed; its text can be changed.
    // With onCancel, it has a Cancel button.
    panel(text, onCancel) {
      const el = box(text, "SuperUploader");
      if (onCancel) {
        const row = document.createElement("div");
        row.className = "buttons";
        const btn = document.createElement("button");
        btn.textContent = "Cancel";
        btn.addEventListener("click", () => {
          btn.disabled = true;
          btn.textContent = "Cancelling…";
          onCancel();
        });
        row.appendChild(btn);
        el.appendChild(row);
      }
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
