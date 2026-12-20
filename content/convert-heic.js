// Converts iPhone photos (HEIC) to JPG.
// The HEIC decoder needs features content scripts aren't allowed to use,
// so it runs in a sandboxed extension page inside a hidden frame. The file
// is sent over a private message channel the website can't see.

(function () {
  let frameReady = null;

  function sandboxFrame() {
    if (!frameReady) {
      frameReady = new Promise((resolve, reject) => {
        const frame = document.createElement("iframe");
        frame.src = chrome.runtime.getURL("sandbox/heic.html");
        frame.style.cssText = "display:none !important";
        frame.setAttribute("aria-hidden", "true");
        frame.onload = () => resolve(frame);
        frame.onerror = () => reject(new Error("sandbox failed to load"));
        (document.body || document.documentElement).appendChild(frame);
      });
    }
    return frameReady;
  }

  async function heicToJpeg(file) {
    const frame = await sandboxFrame();
    const buf = await file.arrayBuffer();
    return new Promise((resolve, reject) => {
      const channel = new MessageChannel();
      const timer = setTimeout(() => reject(new Error("timed out")), 120000);
      channel.port1.onmessage = (e) => {
        clearTimeout(timer);
        if (e.data.ok) resolve(new Blob([e.data.buf], { type: "image/jpeg" }));
        else reject(new Error(e.data.error));
      };
      frame.contentWindow.postMessage({ type: "heic", buf }, "*", [channel.port2, buf]);
    });
  }

  SU.addConverter({
    setting: "heic",
    label: "JPG",
    ext: ".jpg",
    type: "image/jpeg",
    from: (f) => /\.(heic|heif)$/i.test(f.name) || /^image\/hei[cf]/.test(f.type),
    run: heicToJpeg,
  });
})();
