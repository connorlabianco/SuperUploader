// Background service worker.
// Loads libraries into a page's content script world when a feature
// needs them (see content/libs.js).

const LIBS = {
  fflate: ["lib/fflate.min.js"],
  pdflib: ["lib/pdf-lib.min.js"],
};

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
