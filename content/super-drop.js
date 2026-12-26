// SuperUploader's own ways in, for sites whose upload handling it can't
// step into (Discord, for example, ignores drops that a script replays):
//
// - Drop targets: as soon as files are dragged over the page, SuperUploader
//   shows its own targets on top of everything (including the site's drop
//   overlay). With one upload box on the page there is one target. With
//   several, each box gets a target over it, named the way the page names
//   it ("Drop for Resume"), plus one at the top that asks where to send
//   the files. Dropping anywhere else works as before.
// - The SuperUpload button: on pages with an upload box, a small button in
//   the corner opens "Choose files" or "Choose a folder". With several
//   boxes, a list then asks which one; hovering a name outlines that box,
//   and "Pick on the page" lets you click the box itself. The last choice
//   is remembered per page and listed first.
//
// The files then go through SuperUploader (clutter, limits, review list,
// metadata...) and reach the site through the chosen box's own file input,
// the way a normal pick does.

(function () {
  if (window.top !== window && window.innerWidth < 300) return; // tiny frames
  const host = document.createElement("superuploader-drop");
  const root = host.attachShadow({ mode: "closed" });
  const isOurs = (e) => e.composedPath().includes(host);

  root.innerHTML = `<style>
    :host { all: initial; }
    * { box-sizing: border-box; font-family: system-ui, "Segoe UI", Roboto, sans-serif; }
    .layer {
      position: fixed; inset: 0; width: auto; height: auto; margin: 0; padding: 0; border: 0;
      background: transparent; overflow: visible; pointer-events: none;
    }
    .target {
      position: fixed; pointer-events: auto; display: flex; flex-direction: column; justify-content: center;
      padding: 10px 16px; border: 2px dashed #0b57d0; border-radius: 10px;
      background: rgba(255,255,255,.94); color: #1f1f1f; text-align: center; box-shadow: 0 6px 24px rgba(0,0,0,.25);
    }
    .target.main { left: 50%; top: 24px; transform: translateX(-50%); width: 380px; min-height: 84px; padding: 16px 24px; }
    .target.over { background: #e8f0fe; border-style: solid; }
    .target b { display: block; font-size: 15px; color: #0b57d0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .target.main b { font-size: 16px; }
    .target span { display: block; margin-top: 4px; font-size: 13px; color: #444746; }
    .mark {
      position: fixed; pointer-events: none; border: 2px solid #0b57d0; border-radius: 6px;
      background: rgba(11,87,208,.08); box-shadow: 0 0 0 4px rgba(11,87,208,.18); z-index: 2147483646;
    }
    .mark[hidden] { display: none; }
    .mark i {
      position: absolute; left: -2px; bottom: 100%; margin-bottom: 4px; font: 600 12px/1 system-ui, sans-serif; font-style: normal;
      color: #fff; background: #0b57d0; border-radius: 4px; padding: 4px 7px; white-space: nowrap;
    }
    .cover { position: fixed; inset: 0; cursor: crosshair; z-index: 2147483646; }
    .cover[hidden] { display: none; }
    .cover p {
      position: fixed; left: 50%; top: 16px; transform: translateX(-50%); margin: 0;
      font: 13px/1.3 system-ui, sans-serif; color: #fff; background: #1f1f1f; border-radius: 6px; padding: 8px 12px;
      box-shadow: 0 2px 8px rgba(0,0,0,.3);
    }
    .pill {
      position: fixed; right: 16px; bottom: var(--bottom, 88px); margin: 0; padding: 0; border: 0; background: none;
      z-index: 2147483646;
    }
    .pill > button {
      display: flex; align-items: center; gap: 6px; cursor: pointer; touch-action: none;
      font: 600 13px/1 system-ui, sans-serif; color: #fff; background: #0b57d0;
      border: 0; border-radius: 999px; padding: 9px 14px 9px 11px; box-shadow: 0 2px 8px rgba(0,0,0,.3);
    }
    .pill > button:hover { background: #0842a0; }
    .pill > button:focus-visible, .menu button:focus-visible, .pick button:focus-visible { outline: 2px solid #0b57d0; outline-offset: 2px; }
    .pill svg { width: 15px; height: 15px; }
    .menu, .pick {
      background: #fff; border: 1px solid #dadce0; border-radius: 8px; box-shadow: 0 4px 16px rgba(0,0,0,.2);
    }
    .menu { position: absolute; right: 0; bottom: calc(100% + 8px); min-width: 190px; padding: 6px 0; }
    .pick { position: fixed; right: 16px; bottom: 16px; width: 300px; padding: 6px 0; z-index: 2147483647; }
    .menu[hidden], .pick[hidden] { display: none; }
    .pick h2 { margin: 0; padding: 8px 14px 6px; font: 600 13px/1.3 system-ui, sans-serif; color: #1f1f1f; }
    .rows { max-height: 260px; overflow-y: auto; }
    .menu button, .pick button {
      display: block; width: 100%; text-align: left; cursor: pointer; border: 0; background: none;
      font: 13px/1.25 system-ui, sans-serif; color: #1f1f1f; padding: 8px 14px;
    }
    .pick .rows button { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .pick .rows small { display: block; color: #5f6368; font-size: 12px; }
    .menu button:hover, .pick button:hover, .pick button:focus { background: #f1f3f4; }
    .menu hr, .pick hr { border: 0; border-top: 1px solid #e0e0e0; margin: 6px 0; }
    .quiet { color: #5f6368 !important; }
    @media (prefers-color-scheme: dark) {
      .target { background: rgba(32,33,36,.94); color: #e3e3e3; border-color: #a8c7fa; }
      .target.over { background: #1f3760; }
      .target b { color: #a8c7fa; }
      .target span { color: #c4c7c5; }
      .menu, .pick { background: #2d2e30; border-color: #5f6368; }
      .menu button, .pick button, .pick h2 { color: #e3e3e3; }
      .menu button:hover, .pick button:hover, .pick button:focus { background: #3c4043; }
      .pick .rows small, .quiet { color: #c4c7c5 !important; }
    }
  </style>
  <div class="layer" popover="manual" role="region" aria-label="SuperUploader drop targets"></div>
  <div class="mark" hidden><i></i></div>
  <div class="cover" hidden><p>Click the upload box to use. Esc goes back.</p></div>
  <div class="pick" role="dialog" aria-label="Choose an upload box" hidden>
    <h2></h2>
    <div class="rows"></div>
    <hr>
    <button data-act="page">Pick on the page</button>
    <button class="quiet" data-act="cancel">Cancel</button>
  </div>
  <div class="pill" hidden>
    <div class="menu" role="menu" hidden>
      <button role="menuitem" data-act="files">Choose files</button>
      <button role="menuitem" data-act="folder">Choose a folder</button>
      <hr>
      <button role="menuitem" class="quiet" data-act="hide">Hide on this site</button>
    </div>
    <button class="open" aria-haspopup="menu" aria-expanded="false" title="Drag to move">
      <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 11V2M4.5 5.5 8 2l3.5 3.5M2.5 11v2.5h11V11"/></svg>
      SuperUpload
    </button>
  </div>`;

  const layer = root.querySelector(".layer");
  const mark = root.querySelector(".mark");
  const cover = root.querySelector(".cover");
  const pick = root.querySelector(".pick");
  const rows = root.querySelector(".rows");
  const pill = root.querySelector(".pill");
  const menu = root.querySelector(".menu");
  const openBtn = root.querySelector(".open");

  function attach() {
    if (!host.isConnected) (document.body || document.documentElement).appendChild(host);
  }

  const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
  const inView = (r) => r.bottom > 0 && r.right > 0 && r.top < innerHeight && r.left < innerWidth;

  // --- Remembered choice (per page) -----------------------------------------------

  const rememberKey = `upload-box:${location.host}${location.pathname}`;
  let remembered = null;
  chrome.storage.local.get(rememberKey).then((v) => { remembered = v[rememberKey] || null; }).catch(() => {});
  function remember(name) {
    remembered = name;
    chrome.storage.local.set({ [rememberKey]: name }).catch(() => {});
  }

  // --- Outline a box on the page ------------------------------------------------------

  function outline(box, scroll) {
    if (!box || !box.anchor || !box.anchor.isConnected) {
      mark.hidden = true;
      return;
    }
    let r = box.anchor.getBoundingClientRect();
    if (scroll && !inView(r)) {
      box.anchor.scrollIntoView({ block: "center" });
      r = box.anchor.getBoundingClientRect();
    }
    Object.assign(mark.style, { left: `${r.left - 4}px`, top: `${r.top - 4}px`, width: `${r.width + 8}px`, height: `${r.height + 8}px` });
    mark.querySelector("i").textContent = box.name;
    mark.hidden = false;
  }

  // --- Asking which box ----------------------------------------------------------------

  let pending = null; // resolve function of the open question

  function finish(box) {
    pick.hidden = true;
    cover.hidden = true;
    mark.hidden = true;
    const done = pending;
    pending = null;
    if (done) done(box);
  }

  // Shows the list of upload boxes; resolves with the chosen one, or null.
  function askBox(boxes, count) {
    if (pending) finish(null);
    attach();
    const ordered = remembered ? [...boxes].sort((a, b) => (b.name === remembered) - (a.name === remembered)) : boxes;
    pick.querySelector("h2").textContent = `Upload ${plural(count, "file", "files")} to`;
    rows.replaceChildren(
      ...ordered.map((box) => {
        const b = document.createElement("button");
        b.textContent = box.name;
        const notes = [];
        if (box.name === remembered) notes.push("Used last time");
        if (!box.input.multiple) notes.push("Takes one file");
        if (!box.anchor) notes.push("Not shown on the page");
        if (notes.length) {
          const s = document.createElement("small");
          s.textContent = notes.join(". ");
          b.appendChild(s);
        }
        b.title = box.name;
        b.addEventListener("click", () => finish(box));
        b.addEventListener("mouseenter", () => outline(box, true));
        b.addEventListener("focus", () => outline(box, true));
        return b;
      })
    );
    pick.hidden = false;
    pick._boxes = boxes;
    // Focus after the file chooser has given focus back to the page.
    setTimeout(() => rows.firstChild && rows.firstChild.focus(), 60);
    return new Promise((resolve) => { pending = resolve; });
  }

  pick.querySelector('[data-act="cancel"]').addEventListener("click", () => finish(null));
  pick.querySelector('[data-act="page"]').addEventListener("click", () => {
    pick.hidden = true;
    mark.hidden = true;
    cover.hidden = false;
  });
  pick.addEventListener("mouseleave", () => { mark.hidden = true; });

  // "Pick on the page": the box under (or nearest to) the pointer.
  function boxAt(x, y) {
    let best = null;
    let bestD = 48;
    for (const box of pick._boxes || []) {
      if (!box.anchor || !box.anchor.isConnected) continue;
      const r = box.anchor.getBoundingClientRect();
      const dx = Math.max(r.left - x, 0, x - r.right);
      const dy = Math.max(r.top - y, 0, y - r.bottom);
      const d = Math.hypot(dx, dy);
      if (d < bestD || (d === 0 && best && r.width * r.height < best.anchor.getBoundingClientRect().width * best.anchor.getBoundingClientRect().height)) {
        best = box;
        bestD = d;
      }
    }
    return best;
  }
  cover.addEventListener("pointermove", (e) => outline(boxAt(e.clientX, e.clientY), false));
  cover.addEventListener("click", (e) => {
    const box = boxAt(e.clientX, e.clientY);
    if (box) finish(box);
  });

  root.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      if (!cover.hidden) {
        cover.hidden = true;
        mark.hidden = true;
        pick.hidden = false;
        rows.firstChild && rows.firstChild.focus();
      } else if (!pick.hidden) finish(null);
      else if (!menu.hidden) {
        closeMenu();
        openBtn.focus();
      }
      e.stopPropagation();
    } else if ((e.key === "ArrowDown" || e.key === "ArrowUp") && !pick.hidden) {
      const items = [...pick.querySelectorAll("button")];
      const i = items.indexOf(root.activeElement);
      const next = items[(i + (e.key === "ArrowDown" ? 1 : items.length - 1)) % items.length];
      next.focus();
      e.preventDefault();
    }
  });
  // Esc while picking on the page: focus is on the page, not in our window.
  window.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !cover.hidden) {
      e.stopImmediatePropagation();
      cover.hidden = true;
      mark.hidden = true;
      pick.hidden = false;
      rows.firstChild && rows.firstChild.focus();
    }
  }, true);

  // --- Sending ------------------------------------------------------------------------------

  async function send(files, read = {}, chosen = null) {
    if (!files.length) return;
    let box = chosen;
    if (!box) {
      const boxes = SU.uploadBoxes();
      if (!boxes.length) return SU.say("This page has no upload box SuperUploader can use.");
      if (boxes.length === 1) box = boxes[0];
      else {
        box = await askBox(boxes, files.length);
        if (!box) return;
        remember(box.name);
      }
    } else remember(box.name);
    if (!box.input.isConnected) return SU.say(`The "${box.name}" upload box is gone from the page. Try again.`);
    return SU.handlePick(box.input, files, { origMultiple: box.input.multiple, viaSuperUploader: true, ...read });
  }

  // --- Drop targets -----------------------------------------------------------------------

  let hideTimer = 0;
  let dragBoxes = [];
  const hasFiles = (e) => e.dataTransfer && [...e.dataTransfer.types].includes("Files");

  function targetEl(cls, title, text) {
    const t = document.createElement("div");
    t.className = `target ${cls}`;
    const b = document.createElement("b");
    b.textContent = title;
    t.appendChild(b);
    if (text) {
      const s = document.createElement("span");
      s.textContent = text;
      t.appendChild(s);
    }
    return t;
  }

  // Builds the targets for this drag: one for the whole page, and with
  // several boxes, one over each box that can be seen.
  function buildTargets() {
    dragBoxes = SU.uploadBoxes();
    const els = [];
    const placed = [];
    if (dragBoxes.length <= 1) {
      els.push(targetEl("main", "Drop here for SuperUploader", "Folders welcome. Files are checked and cleaned before upload."));
    } else {
      els.push(targetEl("main", "Drop here for SuperUploader", `Then choose one of the ${dragBoxes.length} upload boxes, or drop on a box itself.`));
      dragBoxes.forEach((box, i) => {
        if (!box.anchor) return;
        const r = box.anchor.getBoundingClientRect();
        if (!inView(r)) return;
        const w = Math.min(Math.max(r.width, 200), innerWidth - 16);
        const h = Math.max(r.height, 56);
        let left = Math.min(Math.max(r.left + r.width / 2 - w / 2, 8), innerWidth - w - 8);
        let top = Math.min(Math.max(r.top + r.height / 2 - h / 2, 8), innerHeight - h - 8);
        // Keep targets from covering each other.
        for (let n = 0; n < placed.length; n++) {
          const p = placed[n];
          if (left < p.left + p.w && left + w > p.left && top < p.top + p.h && top + h > p.top) {
            top = p.top + p.h + 6;
            n = -1;
          }
        }
        placed.push({ left, top, w, h });
        const t = targetEl("box", `Drop for ${box.name}`);
        t.dataset.box = String(i);
        Object.assign(t.style, { left: `${left}px`, top: `${top}px`, width: `${w}px`, height: `${h}px` });
        els.push(t);
      });
    }
    // The main target goes at the top, or at the bottom if a box's target
    // is already at the top.
    const MAIN_W = 380, MAIN_H = 84;
    const mainLeft = innerWidth / 2 - MAIN_W / 2;
    const hits = (top) => placed.some((p) => mainLeft < p.left + p.w && mainLeft + MAIN_W > p.left && top < p.top + p.h && top + MAIN_H > p.top);
    if (hits(24) && !hits(innerHeight - MAIN_H - 24)) els[0].style.top = `${innerHeight - MAIN_H - 24}px`;
    layer.replaceChildren(...els);
  }

  function showTargets() {
    attach();
    if (!layer.matches(":popover-open")) {
      buildTargets();
      try { layer.showPopover(); } catch { /* not supported: stays hidden */ }
    }
    clearTimeout(hideTimer);
    // Dragging out of the window or pressing Esc sends no event we can rely
    // on, so the targets hide shortly after the drag stops moving.
    hideTimer = setTimeout(hideTargets, 700);
  }

  function hideTargets() {
    clearTimeout(hideTimer);
    if (layer.matches(":popover-open")) layer.hidePopover();
  }

  // The target under the pointer, if any.
  function targetAt(e) {
    const el = root.elementFromPoint(e.clientX, e.clientY);
    return el && el.closest && el.closest(".target");
  }

  // Lets the site know the drag is over, so overlays it showed close.
  function endSiteDrag() {
    SU.dispatching = true;
    try {
      for (const type of ["dragleave", "dragend"]) {
        document.documentElement.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, composed: true, dataTransfer: new DataTransfer() }));
      }
    } finally {
      SU.dispatching = false;
    }
  }

  function onDragEnterOrOver(e) {
    if (SU.dispatching || !hasFiles(e) || !SU.isOn() || SU.settings.dropTarget === false) return;
    if (!layer.matches(":popover-open") && !SU.hasUploadBox()) return; // nothing to send files to
    showTargets();
    const over = isOurs(e) && targetAt(e);
    for (const t of layer.children) t.classList.toggle("over", t === over);
    if (over) {
      // Over one of our targets: accept the drop, and keep it from the site.
      e.preventDefault();
      e.stopImmediatePropagation();
      e.dataTransfer.dropEffect = "copy";
    }
  }

  function onDrop(e) {
    if (SU.dispatching) return;
    const over = isOurs(e) && layer.matches(":popover-open") && targetAt(e);
    if (!over) {
      hideTargets();
      return;
    }
    e.preventDefault();
    e.stopImmediatePropagation();
    const box = over.dataset.box !== undefined ? dragBoxes[Number(over.dataset.box)] : null;
    hideTargets();
    // Entries must be read while the drop event is running.
    const items = [...e.dataTransfer.items].filter((i) => i.kind === "file");
    const entries = items.map((i) => i.webkitGetAsEntry && i.webkitGetAsEntry()).filter(Boolean);
    const plain = [...e.dataTransfer.files];
    endSiteDrag();
    (async () => {
      const stats = {};
      const files = entries.some((en) => en.isDirectory) ? await SU.readEntries(entries, stats) : plain;
      await send(files, { readSkipped: stats.skipped, readFailed: stats.failed }, box);
    })().catch((err) => console.error("[SuperUploader]", err));
  }

  window.addEventListener("dragenter", onDragEnterOrOver, true);
  window.addEventListener("dragover", onDragEnterOrOver, true);
  window.addEventListener("drop", onDrop, true);
  window.addEventListener("dragend", hideTargets, true);

  // --- The SuperUpload button --------------------------------------------------------------

  const site = location.hostname;
  let moved = false;

  function pillWanted() {
    return (
      SU.isOn() &&
      SU.settings.showPill !== false &&
      !(SU.settings.pillHiddenSites || []).includes(site) &&
      SU.hasUploadBox()
    );
  }

  function refreshPill() {
    const want = pillWanted();
    if (want) attach();
    pill.hidden = !want;
    if (!want) closeMenu();
  }

  function openMenu() {
    menu.hidden = false;
    openBtn.setAttribute("aria-expanded", "true");
    menu.querySelector("button").focus();
  }

  function closeMenu() {
    menu.hidden = true;
    openBtn.setAttribute("aria-expanded", "false");
  }

  // A picker of our own (inside our closed shadow root, so the site and
  // SuperUploader's own pick handling don't see it).
  function choose(folder) {
    return new Promise((resolve) => {
      const input = document.createElement("input");
      input.type = "file";
      input.multiple = true;
      if (folder) input.webkitdirectory = true;
      input.hidden = true;
      input.dataset.suOwn = "1"; // SuperUploader's own picker: not a site's upload box
      input.addEventListener("change", () => { resolve([...input.files]); input.remove(); }, { once: true });
      input.addEventListener("cancel", () => { resolve([]); input.remove(); }, { once: true });
      root.appendChild(input);
      input.click();
      // The menu is closed, so let go of focus: what comes next (the list
      // of boxes or the review list) takes it.
      if (root.activeElement) root.activeElement.blur();
    });
  }

  menu.addEventListener("click", async (e) => {
    const act = e.target.closest("button") && e.target.closest("button").dataset.act;
    if (!act) return;
    closeMenu();
    if (act === "hide") {
      const { pillHiddenSites = [] } = await suGetSettings();
      await suSaveSettings({ pillHiddenSites: [...new Set([...pillHiddenSites, site])] });
      SU.say("The SuperUpload button is hidden on this site. Turn it back on in SuperUploader's settings.");
      return;
    }
    const files = await choose(act === "folder");
    send(files).catch((err) => console.error("[SuperUploader]", err));
  });

  // Click opens the menu; dragging moves the button up or down (remembered
  // per site).
  openBtn.addEventListener("pointerdown", (e) => {
    moved = false;
    const startY = e.clientY;
    const startBottom = parseFloat(getComputedStyle(pill).bottom);
    const move = (ev) => {
      const dy = ev.clientY - startY;
      if (Math.abs(dy) > 4) moved = true;
      if (moved) pill.style.setProperty("--bottom", `${Math.min(innerHeight - 60, Math.max(8, startBottom - dy))}px`);
    };
    const up = () => {
      window.removeEventListener("pointermove", move, true);
      window.removeEventListener("pointerup", up, true);
      if (moved) {
        const bottom = parseFloat(getComputedStyle(pill).bottom);
        chrome.storage.local.set({ [`pill:${site}`]: bottom }).catch(() => {});
      }
    };
    window.addEventListener("pointermove", move, true);
    window.addEventListener("pointerup", up, true);
  });

  openBtn.addEventListener("click", () => {
    if (moved) return;
    menu.hidden ? openMenu() : closeMenu();
  });

  window.addEventListener("pointerdown", (e) => { if (!isOurs(e)) closeMenu(); }, true);

  chrome.storage.local.get(`pill:${site}`).then((v) => {
    if (v[`pill:${site}`]) pill.style.setProperty("--bottom", `${v[`pill:${site}`]}px`);
  }).catch(() => {});

  // Upload boxes come and go as the page changes, so check now and then:
  // at most every 1.5 s, since busy pages (chat apps) change constantly.
  let checkTimer = 0;
  const schedule = () => {
    if (checkTimer) return;
    checkTimer = setTimeout(() => { checkTimer = 0; refreshPill(); }, 1500);
  };
  new MutationObserver(schedule).observe(document.documentElement, { childList: true, subtree: true });
  chrome.storage.onChanged.addListener(schedule);
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", schedule);
  else schedule();
})();
