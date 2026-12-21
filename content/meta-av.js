// Video and audio metadata.
// MP4 / MOV / M4A: location, device make and model, and dates live in
//   "udta" and "meta" boxes. They're renamed to "free" (empty space) and
//   blanked, so nothing else in the file has to move. Creation dates are
//   zeroed.
// MP3: removes ID3 tags (title/artist tags can include personal info,
//   recording device and dates), at the start and the end, and the
//   APE and Lyrics3 tags some taggers add at the end.

//
// Fingerprints: content credentials (C2PA) boxes are removed with "unique
// IDs" on. With "app and encoder names" on, the settings text encoders
// write into the video or audio stream itself ("x264 - core 164 ...",
// "Lavc60.31.102") is overwritten with spaces, which players ignore, and
// the "compressor name" in the video track description is blanked. In
// MP3s the encoder's version number is blanked the same way.

(function () {
  const ascii = (b, at) => String.fromCharCode(b[at], b[at + 1], b[at + 2], b[at + 3]);
  const CONTAINERS = new Set(["moov", "trak", "mdia", "minf", "edts", "stbl"]);
  // Video track descriptions have a 32-byte "compressor name" field, 50
  // bytes in, where encoders write their name and version.
  const VIDEO_ENTRIES = new Set(["avc1", "avc3", "hvc1", "hev1", "mp4v", "vp08", "vp09", "av01", "encv",
    "apch", "apcn", "apcs", "apco", "ap4h", "jpeg", "mjpa", "s263", "dvh1", "dvhe"]);
  const COMPRESSOR_NAME = 50;
  const HIDE = new Set(["udta", "meta", "uuid"]);
  const DATED = new Set(["mvhd", "tkhd", "mdhd"]);
  // Inside "hdlr", after 24 fixed bytes, is free text naming the app or
  // device that recorded the track ("Core Media Video" and the like).
  const HDLR_NAME = 24;

  // Set when walk() actually changes a byte, so an MP4 with nothing to
  // remove is handed back untouched instead of as a new copy.
  let touched = false;
  const same = (bytes, at, text) => [...text].every((ch, i) => bytes[at + i] === ch.charCodeAt(0));

  // Content credentials (C2PA) live in a "uuid" box with this ID.
  const C2PA_UUID = "d8fec3d61b0e483c92975828877ec481";

  // Encoder text inside the media data, and the 16-byte ID x264/x265 put
  // in front of it. Only the start of the data is searched: encoders
  // write it once, with the first frame.
  const SIGNATURES = ["x264 - core ", "x265 (build ", "Lavc", "Lavf", "HandBrake "].map((s) => [...s].map((c) => c.charCodeAt(0)));
  const SEARCH_LIMIT = 8 * 1024 * 1024;
  const printable = (b) => b >= 0x20 && b < 0x7f;

  function indexOf(bytes, pattern, from, to) {
    const first = pattern[0];
    for (let i = from; i <= to - pattern.length; i++) {
      if (bytes[i] !== first) continue;
      let j = 1;
      while (j < pattern.length && bytes[i + j] === pattern[j]) j++;
      if (j === pattern.length) return i;
    }
    return -1;
  }

  // Overwrites encoder text in bytes[from, to) with spaces. Returns
  // whether anything changed. Spaces (0x20) can't create a start code in
  // H.264/H.265 data, so the stream stays valid.
  function blankSignatures(bytes, from, to) {
    let changed = false;
    for (const sig of SIGNATURES) {
      let at = from;
      while ((at = indexOf(bytes, sig, at, to)) !== -1) {
        // "Lavc"/"Lavf" only count when a version number follows.
        if (sig.length === 4 && !(bytes[at + 4] >= 0x30 && bytes[at + 4] <= 0x39)) {
          at += 4;
          continue;
        }
        let end = at;
        while (end < to && printable(bytes[end])) end++;
        bytes.fill(0x20, at, end);
        if (sig.length > 4 && at - 16 >= from) bytes.fill(0x20, at - 16, at); // the encoder's ID
        changed = true;
        at = end;
      }
    }
    return changed;
  }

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

      if (type === "uuid" && o.fpIds && isUuid(bytes, pos + header, C2PA_UUID)) {
        bytes.set([0x66, 0x72, 0x65, 0x65], pos + 4);
        bytes.fill(0, pos + header, pos + size);
        touched = true;
      } else if (type === "mdat" && o.fpTools) {
        if (blankSignatures(bytes, pos + header, Math.min(pos + size, pos + header + SEARCH_LIMIT))) touched = true;
      } else if (HIDE.has(type) && !(type === "uuid" && !isXmpUuid(bytes, pos + header))) {
        if ((o.avLocation || o.avDeviceDates) && !same(bytes, pos + 4, "free")) {
          // Rename to "free" so players skip it, and blank its contents so
          // the data is really gone, not just hidden.
          bytes.set([0x66, 0x72, 0x65, 0x65], pos + 4);
          bytes.fill(0, pos + header, pos + size);
          touched = true;
        }
      } else if (DATED.has(type) && o.avDeviceDates) {
        const v = bytes[pos + header];
        const at = pos + header + 4;
        const n = v === 1 ? 16 : 8;
        if (bytes.subarray(at, at + n).some((b) => b !== 0)) touched = true;
        bytes.fill(0, at, at + n); // creation + modification time
      } else if (type === "stsd" && o.fpTools) {
        // Full box (4 bytes), entry count (4 bytes), then the entries.
        let e = pos + header + 8;
        while (e + 8 <= pos + size) {
          const entrySize = view.getUint32(e);
          if (entrySize < 8 || e + entrySize > pos + size) break;
          const at = e + COMPRESSOR_NAME;
          if (VIDEO_ENTRIES.has(ascii(bytes, e + 4)) && at + 32 <= e + entrySize && bytes.subarray(at, at + 32).some((b) => b !== 0)) {
            bytes.fill(0, at, at + 32);
            touched = true;
          }
          e += entrySize;
        }
      } else if (type === "hdlr" && o.avDeviceDates) {
        const at = pos + header + HDLR_NAME;
        if (at < pos + size && bytes.subarray(at, pos + size).some((b) => b !== 0)) {
          bytes.fill(0, at, pos + size);
          touched = true;
        }
      } else if (CONTAINERS.has(type)) {
        walk(bytes, view, pos + header, pos + size, o);
      }
      pos += size;
    }
  }

  // The XMP block in MP4 files is a "uuid" box with this ID.
  const XMP_UUID = "be7acfcb97a942e89c71999491e3afac";
  function isUuid(bytes, at, id) {
    return [...bytes.subarray(at, at + 16)].map((b) => b.toString(16).padStart(2, "0")).join("") === id;
  }
  const isXmpUuid = (bytes, at) => isUuid(bytes, at, XMP_UUID);

  // bytes is already a private copy (read by meta-core.js), so it is
  // edited in place. Copying a large video again would double memory use.
  function cleanMp4(bytes, o) {
    if (!o.avLocation && !o.avDeviceDates && !o.fpIds && !o.fpTools) return null;
    touched = false;
    walk(bytes, new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), 0, bytes.length, o);
    return touched ? bytes : null;
  }

  // CRC-16 used by the LAME tag (polynomial 0x8005, reflected).
  function crc16(bytes) {
    let crc = 0;
    for (const b of bytes) {
      crc ^= b;
      for (let k = 0; k < 8; k++) crc = crc & 1 ? (crc >>> 1) ^ 0xa001 : crc >>> 1;
    }
    return crc;
  }

  // The first MP3 frame can hold a "LAME" tag: encoder name and version
  // ("LAME3.100", "Lavc60.31"), then encoder settings, then a checksum. Blanks the version and fixes the checksum.
  function blankMp3Encoder(bytes, start) {
    for (const name of ["LAME", "Lavc", "Lavf", "GOGO"]) {
      const at = indexOf(bytes, [...name].map((c) => c.charCodeAt(0)), start, Math.min(bytes.length, start + 2048));
      if (at === -1) continue;
      const crcWasValid = (() => {
        const x = Math.max(indexOf(bytes, [0x58, 0x69, 0x6e, 0x67], start, at), indexOf(bytes, [0x49, 0x6e, 0x66, 0x6f], start, at));
        const f = [36, 21, 13].map((d) => x - d).find((g) => x > -1 && g >= start && bytes[g] === 0xff);
        return f !== undefined && crc16(bytes.subarray(f, at + 34)) === ((bytes[at + 34] << 8) | bytes[at + 35]);
      })();
      let changed = false;
      for (let i = at + 4; i < at + 9; i++) {
        if (bytes[i] !== 0x20) changed = true;
        bytes[i] = 0x20;
      }
      // The checksum normally covers the frame from its start up to the
      // checksum itself, 34 bytes into the tag. The frame starts 13, 21 or
      // 36 bytes before the "Xing"/"Info" header, depending on the MPEG
      // version and channels. Some encoders compute it differently; then
      // the original didn't check out either, and it's left as it was.
      const xing = Math.max(indexOf(bytes, [0x58, 0x69, 0x6e, 0x67], start, at), indexOf(bytes, [0x49, 0x6e, 0x66, 0x6f], start, at));
      const frame = [36, 21, 13].map((d) => xing - d)
        .find((f) => xing > -1 && f >= start && bytes[f] === 0xff && (bytes[f + 1] & 0xe0) === 0xe0);
      if (frame !== undefined && crcWasValid) {
        const crc = crc16(bytes.subarray(frame, at + 34));
        bytes[at + 34] = crc >> 8;
        bytes[at + 35] = crc & 0xff;
      }
      return changed;
    }
    return false;
  }

  function cleanMp3(bytes, o) {
    if (!o.avLocation && !o.avDeviceDates && !o.fpTools) return null;
    let toolsChanged = false;
    let start = 0;
    // ID3v2 tags at the start (there can be more than one).
    while (start + 10 <= bytes.length && ascii(bytes, start).startsWith("ID3")) {
      const b = bytes.subarray(start + 6, start + 10);
      const size = (b[0] << 21) | (b[1] << 14) | (b[2] << 7) | b[3];
      const footer = bytes[start + 5] & 0x10 ? 10 : 0;
      start += 10 + size + footer;
    }
    // Tags at the end can be stacked in any order, so keep peeling them
    // off until none is left.
    if (!o.avLocation && !o.avDeviceDates) {
      // Only the encoder name to blank.
      return o.fpTools && blankMp3Encoder(bytes, start) ? bytes : null;
    }
    if (o.fpTools) toolsChanged = blankMp3Encoder(bytes, start);
    let end = bytes.length;
    const text = (at, n) => String.fromCharCode(...bytes.subarray(at, at + n));
    const le32 = (at) => bytes[at] | (bytes[at + 1] << 8) | (bytes[at + 2] << 16) | (bytes[at + 3] << 24);
    for (let peeled = true; peeled && end > start; ) {
      peeled = false;
      if (end - start >= 227 && text(end - 227, 4) === "TAG+") {
        end -= 227; // enhanced ID3v1
        peeled = true;
      } else if (end - start >= 128 && text(end - 128, 3) === "TAG") {
        end -= 128; // ID3v1
        peeled = true;
      } else if (end - start >= 32 && text(end - 32, 8) === "APETAGEX") {
        const size = le32(end - 32 + 12) >>> 0; // items + footer
        const hasHeader = bytes[end - 32 + 23] & 0x80;
        const total = size + (hasHeader ? 32 : 0);
        if (total > end - start) throw SU.cleanError("the file is damaged");
        end -= total;
        peeled = true;
      } else if (end - start >= 15 && text(end - 9, 9) === "LYRICS200") {
        const size = parseInt(text(end - 15, 6), 10);
        if (!(size > 0) || size + 15 > end - start) throw SU.cleanError("the file is damaged");
        end -= size + 15;
        peeled = true;
      } else if (end - start >= 10 && text(end - 10, 3) === "3DI") {
        const b = bytes.subarray(end - 4, end);
        end -= 20 + ((b[0] << 21) | (b[1] << 14) | (b[2] << 7) | b[3]); // ID3v2 with footer
        peeled = true;
      }
    }
    if (start >= end) throw SU.cleanError("the file is damaged");
    if (start === 0 && end === bytes.length) return toolsChanged ? bytes : null;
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
