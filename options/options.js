// Settings page: shows one section at a time, and saves every checkbox
// and dropdown as soon as it changes.

// Where "Report a broken site" goes. Change this to your repo's issues page.
const REPORT_URL = "https://github.com/YOUR-USERNAME/superuploader/issues";

// --- Sections -------------------------------------------------------------

function showSection() {
  const sections = [...document.querySelectorAll("main section")];
  const id = location.hash.slice(1);
  const current = sections.find((s) => s.id === id) || sections[0];
  for (const s of sections) s.hidden = s !== current;
  for (const a of document.querySelectorAll("nav a")) {
    if (a.getAttribute("href") === "#" + current.id) a.setAttribute("aria-current", "page");
    else a.removeAttribute("aria-current");
  }
}
window.addEventListener("hashchange", showSection);
showSection();

// --- Checkboxes and dropdowns ---------------------------------------------
// Each control has data-key, e.g. "showProgress" or "meta.photoLocation".

function read(settings, key) {
  return key.split(".").reduce((obj, k) => obj[k], settings);
}

async function save(key, value) {
  const [group, name] = key.split(".");
  if (!name) return suSaveSettings({ [group]: value });
  const settings = await suGetSettings();
  return suSaveSettings({ [group]: { ...settings[group], [name]: value } });
}

async function bindControls() {
  const settings = await suGetSettings();
  for (const el of document.querySelectorAll("[data-key]")) {
    const key = el.dataset.key;
    if (el.type === "checkbox") {
      el.checked = read(settings, key);
      el.addEventListener("change", () => save(key, el.checked));
    } else {
      el.value = String(read(settings, key));
      el.addEventListener("change", () =>
        save(key, el.dataset.type === "number" ? Number(el.value) : el.value)
      );
    }
  }
}

// --- Sites ----------------------------------------------------------------

function siteRow(name, onRemove, buttonText) {
  const row = document.createElement("div");
  row.className = "row";
  const text = document.createElement("span");
  text.className = "text";
  text.textContent = name;
  const button = document.createElement("button");
  button.textContent = buttonText;
  button.addEventListener("click", onRemove);
  row.append(text, button);
  return row;
}

function emptyRow(text) {
  const row = document.createElement("div");
  row.className = "row empty";
  row.textContent = text;
  return row;
}

async function renderSites() {
  const settings = await suGetSettings();

  const disabled = document.getElementById("disabled-list");
  if (disabled) {
    disabled.replaceChildren(
      ...(settings.disabledSites.length
        ? settings.disabledSites.map((site) =>
            siteRow(site, () =>
              suSaveSettings({ disabledSites: settings.disabledSites.filter((s) => s !== site) }), "Turn back on")
          )
        : [emptyRow("No sites yet. Turn SuperUploader off for a site from the toolbar popup, or add one here.")])
    );
  }

  const pillHidden = document.getElementById("pill-hidden-list");
  if (pillHidden) {
    const sites = settings.pillHiddenSites || [];
    pillHidden.replaceChildren(
      ...(sites.length
        ? sites.map((site) =>
            siteRow(site, () => suSaveSettings({ pillHiddenSites: sites.filter((s) => s !== site) }), "Show again"))
        : [emptyRow('None. Hide it on a site with "Hide on this site" in the button\'s menu.')])
    );
  }

  const taught = document.getElementById("taught-list");
  if (taught) {
    const sites = Object.keys(settings.taughtSites);
    taught.replaceChildren(
      ...(sites.length
        ? sites.map((site) =>
            siteRow(`${site}: "${settings.taughtSites[site].text || "button"}"`, () => {
              const rest = { ...settings.taughtSites };
              delete rest[site];
              suSaveSettings({ taughtSites: rest });
            }, "Forget")
          )
        : [emptyRow("No sites taught yet.")])
    );
  }
}

const addSite = document.getElementById("add-site");
if (addSite) {
  addSite.addEventListener("submit", async (e) => {
    e.preventDefault();
    const field = document.getElementById("add-site-name");
    let site = field.value.trim().toLowerCase();
    try {
      site = new URL(site.includes("://") ? site : "https://" + site).hostname;
    } catch {
      return;
    }
    const { disabledSites } = await suGetSettings();
    if (!disabledSites.includes(site)) await suSaveSettings({ disabledSites: [...disabledSites, site] });
    field.value = "";
  });
}

chrome.storage.onChanged.addListener(renderSites);

// --- Where SuperUploader works (Chrome permissions) ------------------------

const ALL = "*://*/*";

async function renderAccess() {
  const { origins = [] } = await chrome.permissions.getAll();
  const web = origins.filter((o) => /^(\*|https?):\/\//.test(o));
  const all = web.includes(ALL);
  const banner = document.getElementById("access-banner");
  if (banner) banner.hidden = web.length > 0;
  const status = document.getElementById("access-status");
  if (!status) return;
  status.textContent = all ? "On all websites" : web.length ? "Only on sites you choose" : "Not on any site yet";
  for (const b of document.querySelectorAll(".all-sites-on")) b.hidden = all;
  document.getElementById("all-sites-off").hidden = !all;
  const list = document.getElementById("allowed-list");
  const sites = web.filter((o) => o !== ALL);
  list.replaceChildren(
    ...(sites.length
      ? sites.map((o) => siteRow(o.replace(/^\w+:\/\/|\/\*$/g, ""), () => chrome.permissions.remove({ origins: [o] }), "Turn off"))
      : all ? [] : [emptyRow('No sites yet. On a site, open the toolbar popup and tick "On for this site".')])
  );
}

for (const b of document.querySelectorAll(".all-sites-on")) {
  b.addEventListener("click", () => chrome.permissions.request({ origins: [ALL] }));
}
const allOff = document.getElementById("all-sites-off");
if (allOff) allOff.addEventListener("click", () => chrome.permissions.remove({ origins: [ALL] }));
chrome.permissions.onAdded.addListener(renderAccess);
chrome.permissions.onRemoved.addListener(renderAccess);
renderAccess();

// --- About ----------------------------------------------------------------

const version = document.getElementById("version");
if (version) version.textContent = "Version " + chrome.runtime.getManifest().version;
const report = document.getElementById("report");
if (report) report.href = REPORT_URL;

bindControls();
renderSites();
