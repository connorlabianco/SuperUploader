// Fingerprints: details that don't say who you are, but can link a file
// to a device, an app, or other files. Unique IDs and app names inside
// files are handled by each metadata cleaner (meta-*.js). This file adds:
// - Re-save photos (off by default): decodes and re-encodes JPG, PNG and
//   WebP photos. This replaces the camera's or app's compression tables,
//   which identify the model or editor that made the photo.
// - File names (off by default): removes dates, times and camera or app
//   prefixes, like "PXL_20240501_183012345.jpg" -> "photo.jpg".
// - File dates (on by default): every file gets "now" as its last-modified
//   date. Pages can read this date, and sites like Drive keep it.
// All three only run while "Remove metadata" is on.

(function () {
  const meta = () => SU.settings.removeMetadata && SU.settings.meta;

  // --- Re-save photos ----------------------------------------------------

  const PHOTO = /\.(jpe?g|jfif|png|webp)$/i;
  const ENCODE = { jpeg: ["image/jpeg", 0.92], png: ["image/png"], webp: ["image/webp", 0.92] };

  // Animated PNG ("acTL") and WebP ("ANIM") would lose every frame but the
  // first, so they're left alone.
  async function isAnimated(file) {
    const head = new Uint8Array(await file.slice(0, 256 * 1024).arrayBuffer());
    const text = String.fromCharCode(...head.subarray(0, Math.min(head.length, 65536)));
    return /\.png$/i.test(file.name) ? text.includes("acTL") : /\.webp$/i.test(file.name) && text.includes("ANIM");
  }

  SU.addProcessor({
    name: "resave",
    order: 25, // after shrinking (which re-encodes anyway), before metadata
    wants: (file) => meta() && meta().fpResave && PHOTO.test(file.name) && !SU.reencoded.has(file),
    async run(file) {
      if (await isAnimated(file)) return file;
      const kind = /\.png$/i.test(file.name) ? "png" : /\.webp$/i.test(file.name) ? "webp" : "jpeg";
      let bitmap;
      try {
        bitmap = await createImageBitmap(file); // applies the rotation tag
      } catch {
        return file; // can't be decoded here; metadata removal still runs
      }
      const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
      const g = canvas.getContext("2d");
      if (kind === "jpeg") {
        g.fillStyle = "#fff";
        g.fillRect(0, 0, canvas.width, canvas.height);
      }
      g.drawImage(bitmap, 0, 0);
      bitmap.close();
      const [type, quality] = ENCODE[kind];
      const blob = await canvas.convertToBlob({ type, quality });
      const out = new File([blob], file.name, { type, lastModified: Date.now() });
      SU.reencoded.add(out);
      return out;
    },
  });

  // --- File names --------------------------------------------------------

  // 2024-05-01, 20240501, 2024_05_01 18.30.12, 20240501_183012345 ...
  const DATE = /(?:19|20)\d{2}[-_.]?(?:0[1-9]|1[0-2])[-_.]?(?:0[1-9]|[12]\d|3[01])(?:[ _T.-]?(?:[01]\d|2[0-3])[-_.:h]?[0-5]\d(?:[-_.:m]?[0-5]\d)?(?:[-_.]?\d{1,6})?)?/g;
  // "at 12.30.45 PM" (Mac screenshots)
  const AT_TIME = /\bat \d{1,2}[.:]\d{2}(?:[.:]\d{2})?(?:\s?[AP]M)?/gi;
  // Names cameras, phones and apps give files.
  const DEVICE = /^(?:IMG|VID|PXL|DSC[NF]?|DCIM|MVIMG|PANO|BURST\d*|MOV|GOPR|GH\d+|GX\d+|DJI|WP|SAM|LRG|PSX|Screenshot|Screen ?Shot|Screen Recording|Photo|Video|Recording|Voice Memo|WhatsApp (?:Image|Video|Audio)|Signal|Snapchat|PHOTO|VIDEO)(?=$|[\s_-])/i;
  // WhatsApp counters (IMG-20240501-WA0012), Pixel's "_MP", copies "~2".
  const EXTRA = /(?:[-_ ]?WA\d{4}|[._]MP\b|~\d+$)/gi;

  function generic(type, ext) {
    if (/^image\//.test(type) || /^(jpe?g|png|webp|gif|heic|heif)$/i.test(ext)) return "photo";
    if (/^video\//.test(type) || /^(mp4|mov|m4v|webm)$/i.test(ext)) return "video";
    if (/^audio\//.test(type) || /^(mp3|m4a|wav|ogg)$/i.test(ext)) return "audio";
    return "file";
  }

  function plainName(name, type) {
    const dot = name.lastIndexOf(".");
    const ext = dot > 0 ? name.slice(dot + 1) : "";
    let stem = dot > 0 ? name.slice(0, dot) : name;
    const before = stem;
    stem = stem.replace(DATE, " ").replace(AT_TIME, " ").replace(EXTRA, " ");
    stem = stem.replace(DEVICE, " ");
    stem = stem.replace(/[\s_.-]{2,}/g, (m) => m.trim()[0] || " ").replace(/^[\s_.-]+|[\s_.-]+$/g, "");
    // Only a camera counter left (like "0042"), or nothing at all.
    if (/^[\d\s_.()-]*$/.test(stem)) stem = generic(type, ext);
    if (stem === before) return name;
    return ext ? `${stem}.${ext}` : stem;
  }

  SU.addProcessor({
    name: "names",
    order: 40,
    // Files inside folders keep their names: a folder's file names often
    // matter (code, website posts named by date...).
    wants: (file) => meta() && meta().fpNames && !SU.pathOf(file).includes("/"),
    async run(file, ctx) {
      let name = plainName(file.name, file.type);
      if (name === file.name) return file;
      // Several "photo.jpg" in one upload become photo.jpg, photo-2.jpg...
      ctx.usedNames = ctx.usedNames || new Map();
      const key = name.toLowerCase();
      const n = (ctx.usedNames.get(key) || 0) + 1;
      ctx.usedNames.set(key, n);
      if (n > 1) name = name.replace(/(\.[^.]*)?$/, `-${n}$1`);
      return new File([file], name, { type: file.type, lastModified: file.lastModified });
    },
  });
  SU.plainName = plainName; // for tests

  // --- File dates ----------------------------------------------------------

  SU.addProcessor({
    name: "file-dates",
    order: 50, // last, so whatever came before gets a fresh date too
    // Older than a minute means it's the file's own date, not one we set.
    wants: (file) => meta() && meta().fpFileDates && Date.now() - file.lastModified > 60 * 1000,
    async run(file) {
      // Wrapping doesn't copy the file's contents.
      return new File([file], file.name, { type: file.type, lastModified: Date.now() });
    },
  });
})();
