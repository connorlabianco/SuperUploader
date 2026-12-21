// Background service worker.
// - Runs SuperUploader only on the sites the user turned it on for (or all
//   sites, if they chose that). Chrome asks the user to allow each one.
// - Adds SuperUploader to pages that are already open when a site is
//   turned on, or when it's installed or updated, so nobody has to refresh.
// - Loads libraries into a page when a feature needs them (content/libs.js).

importScripts("shared/scripts.js");

const LIBS = {
  fflate: ["lib/fflate.min.js"],
  pdflib: ["lib/pdf-lib.min.js"],
  mediabunny: ["lib/mediabunny.js"],
};

// --- Which sites SuperUploader runs on ------------------------------------

async function grantedOrigins() {
  const { origins = [] } = await chrome.permissions.getAll();
  return origins.filter((o) => /^(\*|https?):\/\//.test(o));
}

// Registers the page scripts for exactly the sites allowed right now.
async function syncScripts() {
  const origins = await grantedOrigins();
  const registered = await chrome.scripting.getRegisteredContentScripts();
  if (registered.length) {
    await chrome.scripting.unregisterContentScripts({ ids: registered.map((s) => s.id) });
  }
  if (!origins.length) return;
  await chrome.scripting.registerContentScripts(
    SU_PAGE_SCRIPTS.map((group) => ({
      id: group.id,
      js: group.js,
      world: group.world,
      matches: origins,
      runAt: "document_start",
      allFrames: true,
      matchOriginAsFallback: true,
      persistAcrossSessions: true,
    }))
  );
}

// Adds SuperUploader to open tabs on these sites. Pages Chrome protects
// (like the Chrome Web Store) are skipped.
async function addToOpenTabs(origins) {
  if (!origins.length) return;
  const tabs = await chrome.tabs.query({ url: origins }).catch(() => []);
  for (const tab of tabs) {
    for (const group of SU_PAGE_SCRIPTS) {
      await chrome.scripting
        .executeScript({ target: { tabId: tab.id, allFrames: true }, files: group.js, world: group.world })
        .catch(() => {}); // protected or closed page
    }
  }
}

chrome.permissions.onAdded.addListener(async ({ origins = [] }) => {
  await syncScripts();
  await addToOpenTabs(origins.filter((o) => /^(\*|https?):\/\//.test(o)));
});

chrome.permissions.onRemoved.addListener(() => syncScripts());

chrome.runtime.onInstalled.addListener(async ({ reason }) => {
  await syncScripts();
  await addToOpenTabs(await grantedOrigins());
  // First install: SuperUploader does nothing until the user chooses where
  // it works, so show them where to choose.
  if (reason === "install" && !(await grantedOrigins()).length) {
    chrome.runtime.openOptionsPage();
  }
});

chrome.runtime.onStartup.addListener(() => syncScripts());

// --- Libraries ------------------------------------------------------------

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg.type !== "su-load-lib") return;
  const files = LIBS[msg.name];
  if (!files || !sender.tab) {
    sendResponse({ ok: false, error: "unknown library" });
    return;
  }
  chrome.scripting
    .executeScript({
      target: { tabId: sender.tab.id, frameIds: [sender.frameId] },
      files,
    })
    .then(() => sendResponse({ ok: true }))
    .catch((err) => sendResponse({ ok: false, error: String(err) }));
  return true; // answer comes later
});
