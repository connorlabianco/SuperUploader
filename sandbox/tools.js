// Runs inside SuperUploader's sandboxed page, where WebAssembly and the
// HEIC decoder are allowed. Jobs arrive over a private message port that
// the website can't see; each answer goes back on the same port.

const WASM_URL = new URL("../lib/mozjpeg_enc.wasm", location.href).href;

const jobs = {
  // HEIC photo -> JPG.
  async heic({ buf }) {
    const blob = new Blob([buf], { type: "image/heic" });
    let out = await heic2any({ blob, toType: "image/jpeg", quality: 0.92 });
    if (Array.isArray(out)) out = out[0]; // photo bursts: use the first
    return out.arrayBuffer();
  },

  // Pixels -> the best-quality MozJPEG that fits under `limit` bytes.
  // Binary search on quality between qlo and qhi (0-100). Returns the
  // smallest attempt if even qlo doesn't fit, with fits: false.
  async jpegFit({ width, height, data, limit, qlo, qhi }) {
    await SUMozJpeg.ready(WASM_URL);
    const image = { width, height, data: new Uint8ClampedArray(data) };
    const enc = (q) => SUMozJpeg.encode(image, { quality: q, progressive: false });
    let best = null;
    let smallest = null;
    let lo = qlo, hi = qhi;
    while (lo <= hi) {
      const q = Math.round((lo + hi) / 2);
      const buf = await enc(q);
      if (!smallest || buf.byteLength < smallest.byteLength) smallest = buf;
      if (buf.byteLength <= limit) {
        best = buf;
        lo = q + 1;
      } else hi = q - 1;
    }
    return best ? { buf: best, fits: true } : { buf: smallest, fits: false };
  },
};

window.addEventListener("message", async (e) => {
  const port = e.ports && e.ports[0];
  if (!port || !e.data || !jobs[e.data.type]) return;
  try {
    const result = await jobs[e.data.type](e.data);
    const buf = result instanceof ArrayBuffer ? result : result.buf;
    port.postMessage({ ok: true, result }, [buf]);
  } catch (err) {
    port.postMessage({ ok: false, error: String(err && err.message ? err.message : err) });
  }
});
