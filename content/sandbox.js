// Bridge to SuperUploader's sandboxed tools page (sandbox/tools.html),
// which runs the HEIC decoder and the MozJPEG encoder. The page sits in a
// hidden frame; each job travels over its own private message channel, so
// the website can't see or answer it.

(function () {
  let frameReady = null;

  function toolsFrame() {
    if (!frameReady) {
      frameReady = new Promise((resolve, reject) => {
        const frame = document.createElement("iframe");
        frame.src = chrome.runtime.getURL("sandbox/tools.html");
        frame.style.cssText = "display:none !important";
        frame.setAttribute("aria-hidden", "true");
        frame.onload = () => resolve(frame);
        frame.onerror = () => reject(new Error("tools page failed to load"));
        (document.body || document.documentElement).appendChild(frame);
      }).catch((err) => {
        frameReady = null;
        throw err;
      });
    }
    return frameReady;
  }

  // Runs a job in the tools page. `transfer` lists buffers to hand over
  // without copying.
  SU.sandbox = async function (type, payload, transfer = [], timeoutMs = 120000) {
    const frame = await toolsFrame();
    return new Promise((resolve, reject) => {
      const channel = new MessageChannel();
      const timer = setTimeout(() => reject(new Error("timed out")), timeoutMs);
      channel.port1.onmessage = (e) => {
        clearTimeout(timer);
        if (e.data.ok) resolve(e.data.result);
        else reject(new Error(e.data.error));
      };
      frame.contentWindow.postMessage({ type, ...payload }, "*", [channel.port2, ...transfer]);
    });
  };
})();
