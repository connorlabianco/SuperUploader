// Shrinks photos that are over a site's size limit, after asking.
//
// The photo is decoded once. For each size it tries, the best quality
// that still fits is found by binary search (about 6 tries, not dozens).
// JPEGs are made with MozJPEG, which gives smaller files than the
// browser's own encoder at the same quality; if MozJPEG can't run, the
// browser's encoder is used instead. Images with transparency become WebP
// when the site accepts it, so the transparency survives. The result is
// only used if it's actually smaller than the original.

(function () {
  // Quality range (0-100) for each "Photo quality" setting.
  const QUALITY = { high: [70, 92], medium: [55, 82], low: [40, 70] };
  const IMAGE = /^image\/(jpeg|png|webp|bmp)$/;

  // Does this bitmap have any see-through pixels? Checked on a small copy.
  function hasTransparency(bitmap) {
    const w = Math.min(64, bitmap.width), h = Math.min(64, bitmap.height);
    const c = new OffscreenCanvas(w, h).getContext("2d");
    c.drawImage(bitmap, 0, 0, w, h);
    const px = c.getImageData(0, 0, w, h).data;
    for (let i = 3; i < px.length; i += 4) if (px[i] < 255) return true;
    return false;
  }

  function draw(bitmap, scale, background) {
    const w = Math.max(1, Math.round(bitmap.width * scale));
    const h = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = new OffscreenCanvas(w, h);
    const g = canvas.getContext("2d");
    if (background) {
      g.fillStyle = background;
      g.fillRect(0, 0, w, h);
    }
    g.drawImage(bitmap, 0, 0, w, h);
    return canvas;
  }

  // Best quality that fits, by binary search, with the browser's encoder.
  async function canvasFit(canvas, type, limit, [qlo, qhi]) {
    let best = null, smallest = null;
    let lo = qlo, hi = qhi;
    while (lo <= hi) {
      const q = Math.round((lo + hi) / 2);
      const blob = await canvas.convertToBlob({ type, quality: q / 100 });
      if (!smallest || blob.size < smallest.size) smallest = blob;
      if (blob.size <= limit) {
        best = blob;
        lo = q + 1;
      } else hi = q - 1;
    }
    return best ? { blob: best, fits: true } : { blob: smallest, fits: false };
  }

  // Best quality that fits, with MozJPEG in the sandboxed tools page.
  async function mozjpegFit(canvas, limit, [qlo, qhi]) {
    const img = canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height);
    const data = img.data.buffer;
    const res = await SU.sandbox("jpegFit", { width: img.width, height: img.height, data, limit, qlo, qhi }, [data]);
    return { blob: new Blob([res.buf], { type: "image/jpeg" }), fits: res.fits };
  }

  let mozjpegWorks = true;

  // A JPEG re-encoded as JPEG shrinks roughly with its file size. Other
  // inputs (a lossless PNG, say) are far bigger than the same picture as a
  // JPEG or WebP, so their file size says little. For those, a small copy
  // is encoded once to measure bytes per pixel, and the scale is worked
  // out from that.
  async function startScale(file, bitmap, type, target, [qlo, qhi], transparent) {
    if (file.type === "image/jpeg") return Math.min(1, Math.sqrt(target / file.size) * 1.6);
    const pixels = bitmap.width * bitmap.height;
    const probeScale = Math.min(1, Math.sqrt(1e6 / pixels)); // about 1 megapixel
    const probe = draw(bitmap, probeScale, transparent ? null : "#fff");
    const blob = await probe.convertToBlob({ type, quality: (qlo + qhi) / 200 });
    const bytesPerPixel = blob.size / (probe.width * probe.height);
    return Math.min(1, Math.sqrt(target / (bytesPerPixel * pixels)));
  }

  async function shrink(file, limit, ctx) {
    const range = QUALITY[SU.settings.imageQuality] || QUALITY.high;
    const target = limit * 0.98;
    const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
    try {
      const alpha = /png|webp/.test(file.type) && hasTransparency(bitmap);
      const webpOk = !ctx.input || SU.accepts(ctx.accept, "x.webp", "image/webp");
      const useWebp = alpha && webpOk;
      const type = useWebp ? "image/webp" : "image/jpeg";

      // Start at a size likely to fit, and shrink further only if needed.
      let scale = await startScale(file, bitmap, type, target, range, useWebp);
      for (let round = 0; round < 6; round++) {
        const canvas = draw(bitmap, scale, useWebp ? null : "#fff");
        let result = null;
        if (!useWebp && mozjpegWorks) {
          try {
            result = await mozjpegFit(canvas, target, range);
          } catch (err) {
            console.warn("[SuperUploader] MozJPEG unavailable, using the browser's encoder", err);
            mozjpegWorks = false;
          }
        }
        if (!result) result = await canvasFit(canvas, type, target, range);
        if (result.fits) return { blob: result.blob, type };
        // Too big even at the lowest quality: shrink the dimensions in
        // proportion to how far over it is, and try again.
        scale *= Math.min(0.9, Math.sqrt(target / result.blob.size) * 0.95);
      }
      return null;
    } finally {
      bitmap.close();
    }
  }

  SU.addProcessor({
    name: "shrink",
    order: 20,
    wants: () => SU.settings.shrink,
    async run(file, ctx) {
      if (!ctx.input || ctx.zipping) return file;
      if (ctx.sizeLimit === undefined) ctx.sizeLimit = SU.findSizeLimit(ctx.input);
      const limit = ctx.sizeLimit;
      if (!limit || file.size <= limit) return file;

      if (!IMAGE.test(file.type)) {
        if (SU.shrinkOther) return SU.shrinkOther(file, limit, ctx);
        SU.say(`${file.name} is ${SU.formatSize(file.size)}, over this site's ${SU.formatSize(limit)} limit.`);
        return file;
      }
      if (SU.settings.shrinkMode === "ask") {
        const yes = await SU.askEach(
          ctx,
          "shrink",
          `${file.name} is ${SU.formatSize(file.size)}. The limit is ${SU.formatSize(limit)}. Shrink it?`
        );
        if (!yes) return null;
      }
      const out = await shrink(file, limit, ctx);
      if (!out || out.blob.size >= file.size) {
        SU.say(`Couldn't shrink ${file.name} enough, so it wasn't uploaded.`);
        return null;
      }
      const ext = out.type === "image/webp" ? ".webp" : ".jpg";
      const name = file.name.replace(/\.[^.]+$/, "") + ext;
      const shrunk = new File([out.blob], name, { type: out.type, lastModified: Date.now() });
      SU.reencoded.add(shrunk);
      return shrunk;
    },
  });
})();
