// Video and audio metadata.
// MP4 / MOV / M4A: location, device make and model, and dates live in
//   "udta" and "meta" boxes. They're renamed to "free" (empty space) so
//   nothing else in the file has to move. Creation dates are zeroed.
// MP3: removes ID3 tags (title/artist tags can include personal info,
//   recording device and dates).

(function () {
  const ascii = (b, at) => String.fromCharCode(b[at], b[at + 1], b[at + 2], b[at + 3]);
  const CONTAINERS = new Set(["moov", "trak", "mdia", "minf", "edts"]);
  const HIDE = new Set(["udta", "meta", "uuid"]);
  const DATED = new Set(["mvhd", "tkhd", "mdhd"]);

  function walk(bytes, view, start, end, o) {
    let pos = start;
    while (pos + 8 <= end) {
      let size = view.getUint32(pos);
      const type = ascii(bytes, pos + 4);
      let header = 8;
      if (size === 1) {
        size = Number(view.getBigUint64(pos + 8));
        header = 16;
      } else if (size === 0) {
        size = end - pos;
      }
      if (size < header || pos + size > end) throw SU.cleanError("the file is damaged");

      if (HIDE.has(type) && !(type === "uuid" && !isXmpUuid(bytes, pos + header))) {
        if (o.avLocation || o.avDeviceDates) bytes.set([0x66, 0x72, 0x65, 0x65], pos + 4); // "free"
      } else if (DATED.has(type) && o.avDeviceDates) {
        const v = bytes[pos + header];
        const at = pos + header + 4;
        bytes.fill(0, at, at + (v === 1 ? 16 : 8)); // creation + modification time
      } else if (CONTAINERS.has(type)) {
        walk(bytes, view, pos + header, pos + size, o);
      }
      pos += size;
    }
  }

  // The XMP block in MP4 files is a "uuid" box with this ID.
  const XMP_UUID = "be7acfcb97a942e89c71999491e3afac";
  function isXmpUuid(bytes, at) {
    return [...bytes.subarray(at, at + 16)].map((b) => b.toString(16).padStart(2, "0")).join("") === XMP_UUID;
  }

  function cleanMp4(bytes, o) {
    if (!o.avLocation && !o.avDeviceDates) return null;
    const out = bytes.slice();
    walk(out, new DataView(out.buffer), 0, out.length, o);
    return out;
  }

  function cleanMp3(bytes, o) {
    if (!o.avLocation && !o.avDeviceDates) return null;
    let start = 0;
    // ID3v2 tags at the start (there can be more than one).
    while (start + 10 <= bytes.length && ascii(bytes, start).startsWith("ID3")) {
      const b = bytes.subarray(start + 6, start + 10);
      const size = (b[0] << 21) | (b[1] << 14) | (b[2] << 7) | b[3];
      const footer = bytes[start + 5] & 0x10 ? 10 : 0;
      start += 10 + size + footer;
    }
    let end = bytes.length;
    // ID3v1 tag: the last 128 bytes, starting with "TAG".
    if (end - start >= 128 && ascii(bytes, end - 128).startsWith("TAG")) end -= 128;
    if (start >= end) throw SU.cleanError("the file is damaged");
    if (start === 0 && end === bytes.length) return null;
    return bytes.slice(start, end);
  }

  SU.addCleaner({
    name: "mp4",
    extensions: /\.(mp4|m4v|m4a|mov|3gp)$/i,
    matches: (b) => ["ftyp", "moov", "wide", "free", "mdat"].includes(ascii(b, 4)),
    clean: cleanMp4,
  });

  SU.addCleaner({
    name: "mp3",
    extensions: /\.mp3$/i,
    matches: (b, file) =>
      /\.mp3$/i.test(file.name) && (ascii(b, 0).startsWith("ID3") || (b[0] === 0xff && (b[1] & 0xe0) === 0xe0)),
    clean: cleanMp3,
  });
})();
