// Popup: quick switches for the current site.
// Sites the user turns off are saved as a list of hostnames
// (e.g. "example.com"). Every other site is on.

const siteOn = document.getElementById("site-on");
const removeMetadata = document.getElementById("remove-metadata");
const zipFolders = document.getElementById("zip-folders");
const teach = document.getElementById("teach");
const notice = document.getElementById("notice");
const noticeText = document.getElementById("notice-text");
const reload = document.getElementById("reload");

// Chrome doesn't let any extension run on the Chrome Web Store,
// including its developer dashboard.
const WEB_STORE = /^https:\/\/(chromewebstore\.google\.com|chrome\.google\.com\/webstore)/;

// The current tab and its hostname. Hostname is null for pages like
// chrome://extensions or the New Tab page, where uploads can't happen.
async function currentTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  let site = null;
  if (!tab) return { tab: { url: "" }, site };
  try {
    const url = new URL(tab.url);
    if (url.protocol === "http:" || url.protocol === "https:") site = url.hostname;
  } catch {}
  return { tab, site };
}

// Is SuperUploader actually running on this page?
async function isRunning(tab) {
  try {
    const res = await chrome.tabs.sendMessage(tab.id, { type: "su-ping" }, { frameId: 0 });
    return Boolean(res && res.running);
  } catch {
    return false;
  }
}

function showNotice(text, offerReload) {
  noticeText.textContent = text;
  reload.hidden = !offerReload;
  notice.hidden = false;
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

  if (!site || WEB_STORE.test(tab.url)) {
    siteOn.checked = false;
    siteOn.disabled = true;
    teach.disabled = true;
    showNotice(
      WEB_STORE.test(tab.url)
        ? "Chrome doesn't let any extension work on the Chrome Web Store, including its developer dashboard. SuperUploader can't help on this page."
        : "Chrome doesn't let extensions work on this page. SuperUploader works on regular websites."
    );
    return;
  }

  // SuperUploader only runs where Chrome has allowed it: this site, or
  // all sites. Ticking the box asks Chrome to allow this site.
  const pattern = `${new URL(tab.url).protocol}//${site}/*`;
  const ALL = "*://*/*";
  let allowed = await chrome.permissions.contains({ origins: [pattern] });
  siteOn.checked = allowed && !settings.disabledSites.includes(site);

  siteOn.addEventListener("change", async () => {
    if (siteOn.checked) {
      // Chrome only shows its "Allow" question straight after a click,
      // so ask before anything else.
      if (!allowed) {
        allowed = await chrome.permissions.request({ origins: [pattern] });
        if (!allowed) {
          siteOn.checked = false;
          return;
        }
      }
      const { disabledSites } = await suGetSettings();
      await suSaveSettings({ disabledSites: disabledSites.filter((s) => s !== site) });
      showNotice("SuperUploader is on for this site.", false);
    } else {
      const { disabledSites } = await suGetSettings();
      await suSaveSettings({ disabledSites: [...disabledSites.filter((s) => s !== site), site] });
      // Give back this site's permission too, unless it came with "all sites".
      if (!(await chrome.permissions.contains({ origins: [ALL] }))) {
        await chrome.permissions.remove({ origins: [pattern] }).catch(() => {});
        allowed = false;
      }
    }
  });

  if (!allowed) {
    teach.disabled = true;
    showNotice('SuperUploader is off on this site. Tick "On for this site" to turn it on; Chrome will ask you to allow it.');
    return;
  }

  if (!(await isRunning(tab))) {
    teach.disabled = true;
    showNotice("SuperUploader isn't running on this page yet. Reload the page to start it.", true);
    reload.addEventListener("click", () => {
      chrome.tabs.reload(tab.id);
      window.close();
    });
    return;
  }

  teach.addEventListener("click", async () => {
    try {
      await chrome.tabs.sendMessage(tab.id, { type: "su-teach" }, { frameId: 0 });
      window.close();
    } catch {
      showNotice("Couldn't start teaching on this page. Reload the page and try again.", true);
    }
  });
}

document.getElementById("open-settings").addEventListener("click", () => {
  chrome.runtime.openOptionsPage();
  window.close();
});

load();
