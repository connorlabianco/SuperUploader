// WebP metadata: removes EXIF and XMP chunks (and the color profile if
// chosen), then fixes the header flags. Image data is copied unchanged.

(function () {
  const ascii = (b, at, n) => String.fromCharCode(...b.subarray(at, at + n));

  function riffChunk(type, data) {
    const pad = data.length & 1;
    const out = new Uint8Array(8 + data.length + pad);
    out.set(new TextEncoder().encode(type), 0);
    new DataView(out.buffer).setUint32(4, data.length, true);
    out.set(data, 8);
    return out;
  }

  // Chunks that make up the image itself.
  const IMAGE = new Set(["VP8 ", "VP8L", "VP8X", "ALPH", "ANIM", "ANMF"]);

  function clean(bytes, opts) {
    const removeAny = SU.photoOptionsOn(opts);
    if (!removeAny && !opts.photoColorProfile && opts.keepRotation) return null;

    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const chunks = [];
    let pos = 12;
    while (pos + 8 <= bytes.length) {
      const type = ascii(bytes, pos, 4);
      const len = view.getUint32(pos + 4, true);
      const end = pos + 8 + len + (len & 1);
      chunks.push({ type, data: bytes.subarray(pos + 8, pos + 8 + len), raw: bytes.subarray(pos, end) });
      pos = end;
    }

    const kept = [];
    for (const c of chunks) {
      if (c.type === "XMP ") {
        if (!removeAny) kept.push(c.raw);
      } else if (c.type === "ICCP") {
        if (!opts.photoColorProfile) kept.push(c.raw);
      } else if (c.type === "EXIF") {
        // Some files start the block with "Exif\0\0".
        const tiff = ascii(c.data, 0, 4) === "Exif" ? c.data.subarray(6) : c.data;
        const cleaned = SU.filterExif(tiff, opts);
        if (cleaned) kept.push(riffChunk("EXIF", cleaned));
      } else if (IMAGE.has(c.type) || !removeAny) {
        kept.push(c.raw);
      } // else: an app's private chunk, which can hold anything
    }

    const size = 12 + kept.reduce((s, p) => s + p.length, 0);
    const out = new Uint8Array(size);
    out.set(bytes.subarray(0, 12), 0);
    new DataView(out.buffer).setUint32(4, size - 8, true);
    let at = 12;
    for (const p of kept) {
      out.set(p, at);
      at += p.length;
    }

    // Update the VP8X flags to say which extras are still there.
    if (ascii(out, 12, 4) === "VP8X") {
      const has = (t) => kept.some((p) => ascii(p, 0, 4) === t);
      let flags = out[20] & ~(0x20 | 0x08 | 0x04);
      if (has("ICCP")) flags |= 0x20;
      if (has("EXIF")) flags |= 0x08;
      if (has("XMP ")) flags |= 0x04;
      out[20] = flags;
    }
    return out;
  }

  SU.addCleaner({
    name: "webp",
    extensions: /\.webp$/i,
    matches: (b) => ascii(b, 0, 4) === "RIFF" && ascii(b, 8, 4) === "WEBP",
    byContents: true,
    clean,
  });
})();
