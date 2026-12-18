// JPEG metadata: removes EXIF (location, camera, dates), XMP, IPTC,
// comments and embedded thumbnails. The image data itself is copied
// unchanged, so there's no quality loss.

(function () {
  const startsWith = (bytes, at, text) =>
    [...text].every((ch, i) => bytes[at + i] === ch.charCodeAt(0));

  function segment(marker, payload) {
    const out = new Uint8Array(4 + payload.length);
    out[0] = 0xff;
    out[1] = marker;
    out[2] = (payload.length + 2) >> 8;
    out[3] = (payload.length + 2) & 0xff;
    out.set(payload, 4);
    return out;
  }

  function clean(bytes, opts) {
    if (bytes[0] !== 0xff || bytes[1] !== 0xd8) throw SU.cleanError("it isn't a valid JPEG");
    const removeAny = SU.photoOptionsOn(opts);
    if (!removeAny && !opts.photoColorProfile) return null;

    const parts = [bytes.subarray(0, 2)];
    let pos = 2;
    while (pos < bytes.length) {
      if (bytes[pos] !== 0xff) throw SU.cleanError("it isn't a valid JPEG");
      const marker = bytes[pos + 1];
      if (marker === 0xff) { pos++; continue; } // padding
      if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
        parts.push(bytes.subarray(pos, pos + 2));
        pos += 2;
        continue;
      }
      const len = (bytes[pos + 2] << 8) | bytes[pos + 3];
      const end = pos + 2 + len;
      const data = bytes.subarray(pos + 4, end);

      if (marker === 0xda) {
        // Start of image data: copy up to the end-of-image marker and stop.
        // Anything after it (extra preview images, trailers) is dropped.
        let eoi = end;
        while (eoi < bytes.length - 1 && !(bytes[eoi] === 0xff && bytes[eoi + 1] === 0xd9)) eoi++;
        parts.push(bytes.subarray(pos, Math.min(eoi + 2, bytes.length)));
        break;
      }

      let keep = true;
      if (marker === 0xe1 && startsWith(data, 0, "Exif\0\0")) {
        keep = false;
        if (removeAny || !opts.keepRotation) {
          const tiff = SU.filterExif(data.subarray(6), opts);
          if (tiff) parts.push(segment(0xe1, new Uint8Array([...new TextEncoder().encode("Exif\0\0"), ...tiff])));
        } else {
          keep = true;
        }
      } else if (marker === 0xe1) {
        keep = !removeAny; // XMP
      } else if (marker === 0xe2 && startsWith(data, 0, "ICC_PROFILE")) {
        keep = !opts.photoColorProfile;
      } else if (marker === 0xe2) {
        keep = !removeAny; // MPF and others
      } else if (marker === 0xe0) {
        keep = startsWith(data, 0, "JFIF"); // drop JFXX thumbnails
      } else if (marker === 0xee) {
        keep = true; // Adobe color info, needed to show colors right
      } else if (marker >= 0xe3 && marker <= 0xef) {
        keep = !removeAny; // IPTC, Photoshop and vendor blocks
      } else if (marker === 0xfe) {
        keep = !removeAny; // comments
      }
      if (keep) parts.push(bytes.subarray(pos, end));
      pos = end;
    }

    const size = parts.reduce((s, p) => s + p.length, 0);
    const out = new Uint8Array(size);
    let at = 0;
    for (const p of parts) {
      out.set(p, at);
      at += p.length;
    }
    return out;
  }

  SU.addCleaner({
    name: "jpeg",
    extensions: /\.(jpe?g|jfif)$/i,
    matches: (b) => b[0] === 0xff && b[1] === 0xd8,
    byContents: true,
    clean,
  });
})();
