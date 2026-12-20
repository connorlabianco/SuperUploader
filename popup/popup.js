// Popup: quick switches for the current site.
// Sites the user turns off are saved as a list of hostnames
// (e.g. "example.com"). Every other site is on.

const siteOn = document.getElementById("site-on");
const removeMetadata = document.getElementById("remove-metadata");
const zipFolders = document.getElementById("zip-folders");
const teach = document.getElementById("teach");

// The current tab and its hostname. Hostname is null for pages like
// chrome://extensions or the New Tab page, where uploads can't happen.
async function currentTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  let site = null;
  try {
    const url = new URL(tab.url);
    if (url.protocol === "http:" || url.protocol === "https:") site = url.hostname;
  } catch {}
  return { tab, site };
}

async function load() {
  const settings = await suGetSettings();
  const { tab, site } = await currentTab();

  removeMetadata.checked = settings.removeMetadata;
  zipFolders.checked = settings.zipDroppedFolders;

  removeMetadata.addEventListener("change", () =>
    suSaveSettings({ removeMetadata: removeMetadata.checked })
  );
  zipFolders.addEventListener("change", () =>
    suSaveSettings({ zipDroppedFolders: zipFolders.checked })
  );

  if (!site) {
    siteOn.checked = false;
    siteOn.disabled = true;
    teach.disabled = true;
    return;
  }

  siteOn.checked = !settings.disabledSites.includes(site);
  siteOn.addEventListener("change", async () => {
    const { disabledSites } = await suGetSettings();
    const others = disabledSites.filter((s) => s !== site);
    await suSaveSettings({ disabledSites: siteOn.checked ? others : [...others, site] });
  });

  teach.addEventListener("click", async () => {
    await chrome.tabs.sendMessage(tab.id, { type: "su-teach" }, { frameId: 0 }).catch(() => {});
    window.close();
  });
}

document.getElementById("open-settings").addEventListener("click", () => {
  chrome.runtime.openOptionsPage();
  window.close();
});

load();
