// PNG metadata: removes text chunks (which can hold XMP, author, software
// and dates), the time chunk and EXIF. Image data is copied unchanged.

(function () {
  const SIG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

  // CRC-32, needed when writing a chunk.
  const TABLE = new Uint32Array(256).map((_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  function crc32(bytes) {
    let c = 0xffffffff;
    for (const b of bytes) c = TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  }

  function chunk(type, data) {
    const out = new Uint8Array(12 + data.length);
    const view = new DataView(out.buffer);
    view.setUint32(0, data.length);
    out.set(new TextEncoder().encode(type), 4);
    out.set(data, 8);
    view.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
    return out;
  }

  function clean(bytes, opts) {
    const removeAny = SU.photoOptionsOn(opts);
    if (!removeAny && !opts.photoColorProfile && opts.keepRotation) return null;

    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const parts = [bytes.subarray(0, 8)];
    let pos = 8;
    while (pos + 8 <= bytes.length) {
      const len = view.getUint32(pos);
      const type = String.fromCharCode(...bytes.subarray(pos + 4, pos + 8));
      const end = pos + 12 + len;
      if (end > bytes.length) throw SU.cleanError("the file is damaged");
      let keep = true;
      if (type === "tEXt" || type === "zTXt" || type === "iTXt") keep = !removeAny;
      else if (type === "tIME") keep = !opts.photoDates;
      else if (type === "iCCP") keep = !opts.photoColorProfile;
      else if (type === "eXIf") {
        keep = false;
        const tiff = SU.filterExif(bytes.subarray(pos + 8, pos + 8 + len), opts);
        if (tiff) parts.push(chunk("eXIf", tiff));
      }
      if (keep) parts.push(bytes.subarray(pos, end));
      pos = end;
      if (type === "IEND") break;
    }

    const out = new Uint8Array(parts.reduce((s, p) => s + p.length, 0));
    let at = 0;
    for (const p of parts) {
      out.set(p, at);
      at += p.length;
    }
    return out;
  }

  SU.addCleaner({
    name: "png",
    extensions: /\.png$/i,
    matches: (b) => SIG.every((v, i) => b[i] === v),
    byContents: true,
    clean,
  });
})();
