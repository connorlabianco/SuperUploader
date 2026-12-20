// Runs inside the sandboxed page. Receives a HEIC file over a private
// message port, converts it to JPG and sends it back.

window.addEventListener("message", async (e) => {
  const port = e.ports && e.ports[0];
  if (!port || !e.data || e.data.type !== "heic") return;
  try {
    const blob = new Blob([e.data.buf], { type: "image/heic" });
    let out = await heic2any({ blob, toType: "image/jpeg", quality: 0.92 });
    if (Array.isArray(out)) out = out[0]; // photo bursts: use the first
    const buf = await out.arrayBuffer();
    port.postMessage({ ok: true, buf }, [buf]);
  } catch (err) {
    port.postMessage({ ok: false, error: String(err && err.message ? err.message : err) });
  }
});
