// Popup: the "On for this site" checkbox.
// Sites the user turns off are saved in chrome.storage.sync as a list of
// hostnames (e.g. "example.com"). Every other site is on.

const toggle = document.getElementById("site-on");

// Returns the hostname of the current tab, or null for pages like
// chrome://extensions or the New Tab page, where uploads can't happen.
async function currentSite() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab || !tab.url) return null;
  const url = new URL(tab.url);
  return url.protocol === "http:" || url.protocol === "https:" ? url.hostname : null;
}

async function load() {
  const site = await currentSite();
  if (!site) {
    toggle.checked = false;
    toggle.disabled = true;
    return;
  }

  const { disabledSites } = await chrome.storage.sync.get({ disabledSites: [] });
  toggle.checked = !disabledSites.includes(site);

  toggle.addEventListener("change", async () => {
    const { disabledSites } = await chrome.storage.sync.get({ disabledSites: [] });
    const others = disabledSites.filter((s) => s !== site);
    await chrome.storage.sync.set({
      disabledSites: toggle.checked ? others : [...others, site],
    });
  });
}

load();
