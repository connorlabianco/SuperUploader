// Reads and rewrites EXIF data (the metadata block inside JPEG, PNG and
// WebP photos). Removes the groups the user chose and keeps the rest,
// including the rotation tag when "Keep rotation" is on.

(function () {
  const TYPE_SIZE = [0, 1, 1, 2, 4, 8, 1, 1, 2, 4, 8, 4, 8];

  const ORIENTATION = 0x0112;
  const EXIF_IFD = 0x8769;
  const GPS_IFD = 0x8825;
  const INTEROP_IFD = 0xa005;

  // Make, model, serial numbers, lens, software, owner.
  const CAMERA = new Set([
    0x010f, 0x0110, 0x0131, 0x013b, 0x013c, 0x8298, 0x9286, 0xa420,
    0xa430, 0xa431, 0xa432, 0xa433, 0xa434, 0xa435,
  ]);
  // Dates and times.
  const DATES = new Set([0x0132, 0x9003, 0x9004, 0x9010, 0x9011, 0x9012, 0x9290, 0x9291, 0x9292]);
  const GPS_DATES = new Set([0x0007, 0x001d]);
  // Always removed: maker notes (serial numbers and more), free-text
  // description and Windows title/comment/author/keywords/subject tags,
  // and an XMP block embedded in EXIF (it repeats everything).
  const ALWAYS = new Set([0x927c, 0x010e, 0x02bc, 0x9c9b, 0x9c9c, 0x9c9d, 0x9c9e, 0x9c9f]);

  function readIFD(view, tiffStart, offset, le) {
    const entries = [];
    const count = view.getUint16(tiffStart + offset, le);
    for (let i = 0; i < count; i++) {
      const at = tiffStart + offset + 2 + i * 12;
      const tag = view.getUint16(at, le);
      const type = view.getUint16(at + 2, le);
      const n = view.getUint32(at + 4, le);
      const size = (TYPE_SIZE[type] || 1) * n;
      const valueAt = size > 4 ? tiffStart + view.getUint32(at + 8, le) : at + 8;
      const raw = new Uint8Array(view.buffer, view.byteOffset + valueAt, size).slice();
      entries.push({ tag, type, count: n, raw });
    }
    return entries;
  }

  function pointer(entries, tag, view, le) {
    const e = entries.find((x) => x.tag === tag);
    if (!e) return null;
    return new DataView(e.raw.buffer).getUint32(0, le);
  }

  // Writes IFDs back into a TIFF block in the same byte order.
  function writeTiff(le, ifd0, exif, gps) {
    const blocks = [ifd0, exif, gps].filter((b) => b && b.length);
    const sizeOf = (entries) =>
      2 + entries.length * 12 + 4 +
      entries.reduce((s, e) => s + (e.raw.length > 4 ? e.raw.length + (e.raw.length & 1) : 0), 0);

    // Work out where each IFD will sit.
    let pos = 8;
    const at = new Map();
    for (const b of blocks) {
      at.set(b, pos);
      pos += sizeOf(b);
    }
    // Fill in pointers to the Exif and GPS IFDs.
    const setPtr = (tag, block) => {
      const e = ifd0.find((x) => x.tag === tag);
      if (!e) return;
      const raw = new Uint8Array(4);
      new DataView(raw.buffer).setUint32(0, at.get(block), le);
      e.raw = raw;
    };
    if (exif && exif.length) setPtr(EXIF_IFD, exif);
    if (gps && gps.length) setPtr(GPS_IFD, gps);

    const out = new Uint8Array(pos);
    const view = new DataView(out.buffer);
    out.set(le ? [0x49, 0x49] : [0x4d, 0x4d], 0);
    view.setUint16(2, 42, le);
    view.setUint32(4, 8, le);

    for (const b of blocks) {
      b.sort((x, y) => x.tag - y.tag);
      const start = at.get(b);
      view.setUint16(start, b.length, le);
      let data = start + 2 + b.length * 12 + 4;
      b.forEach((e, i) => {
        const p = start + 2 + i * 12;
        view.setUint16(p, e.tag, le);
        view.setUint16(p + 2, e.type, le);
        view.setUint32(p + 4, e.count, le);
        if (e.raw.length > 4) {
          view.setUint32(p + 8, data, le);
          out.set(e.raw, data);
          data += e.raw.length + (e.raw.length & 1);
        } else {
          out.set(e.raw, p + 8);
        }
      });
      view.setUint32(start + 2 + b.length * 12, 0, le); // no next IFD (drops thumbnail)
    }
    return out;
  }

  // Returns a cleaned TIFF block, or null if nothing should be kept.
  // opts: the user's metadata settings.
  SU.filterExif = function (tiff, opts) {
    const view = new DataView(tiff.buffer, tiff.byteOffset, tiff.byteLength);
    const le = view.getUint16(0) === 0x4949;
    const ifd0All = readIFD(view, 0, view.getUint32(4, le), le);

    const everything = opts.photoLocation && opts.photoCamera && opts.photoDates;
    const keepTag = (tag) =>
      !ALWAYS.has(tag) &&
      !(opts.fpIds && tag === 0xa420) && // ImageUniqueID
      !(opts.photoCamera && CAMERA.has(tag)) &&
      !(opts.photoDates && DATES.has(tag)) &&
      !(tag === ORIENTATION && !opts.keepRotation) &&
      tag !== INTEROP_IFD;

    let ifd0, exif = null, gps = null;
    if (everything) {
      // Remove everything except rotation.
      ifd0 = ifd0All.filter((e) => e.tag === ORIENTATION && opts.keepRotation);
    } else {
      ifd0 = ifd0All.filter((e) => keepTag(e.tag) || e.tag === EXIF_IFD || e.tag === GPS_IFD);
      const exifAt = pointer(ifd0All, EXIF_IFD, view, le);
      if (exifAt !== null) exif = readIFD(view, 0, exifAt, le).filter((e) => keepTag(e.tag));
      const gpsAt = pointer(ifd0All, GPS_IFD, view, le);
      if (gpsAt !== null && !opts.photoLocation) {
        gps = readIFD(view, 0, gpsAt, le).filter((e) => !(opts.photoDates && GPS_DATES.has(e.tag)));
      }
      if (!exif || !exif.length) ifd0 = ifd0.filter((e) => e.tag !== EXIF_IFD);
      if (!gps || !gps.length) ifd0 = ifd0.filter((e) => e.tag !== GPS_IFD);
    }
    if (!ifd0.length) return null;
    return writeTiff(le, ifd0, exif, gps);
  };

  // Reads the rotation value (1 = upright) from a TIFF block.
  SU.exifOrientation = function (tiff) {
    try {
      const view = new DataView(tiff.buffer, tiff.byteOffset, tiff.byteLength);
      const le = view.getUint16(0) === 0x4949;
      const e = readIFD(view, 0, view.getUint32(4, le), le).find((x) => x.tag === ORIENTATION);
      return e ? new DataView(e.raw.buffer).getUint16(0, le) : 1;
    } catch {
      return 1;
    }
  };
})();
