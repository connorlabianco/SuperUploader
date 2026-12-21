// "Make every upload unique" (off by default): puts a few random
// characters in a place every app ignores, so the same file has a
// different hash (SHA-256, MD5...) each time it's uploaded. Sites then
// can't match your uploads to each other, or to the same file elsewhere,
// by hash. What the file shows, plays or contains doesn't change.
//
// Where the random text goes, by type:
//   JPG          a comment segment right after the start of the file
//   PNG          a "Comment" text chunk after the header
//   GIF          a comment block before the end of the file
//   WebP         an extra chunk at the end (plain WebP files are first
//                given the extended header, which allows extra chunks)
//   PDF          a comment line just before the final %%EOF
//   MP4, MOV, M4A, HEIC, AVIF   an empty "free" box at the end
//   MP3          a small ID3 comment tag at the start
//   Zip, Word, Excel, PowerPoint   the zip archive's comment
// Other types (plain text, for example) have no such place, so they're
// left as they are.
// Files are joined from slices, so big videos aren't copied in memory.

(function () {
  const enc = new TextEncoder();

  // 32 random hex characters. ASCII only, so it can't look like an
  // audio frame or a PDF/zip structure.
  function randomText() {
    const b = crypto.getRandomValues(new Uint8Array(16));
    return [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
  }

  const u32be = (n) => new Uint8Array([n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255]);
  const u32le = (n) => new Uint8Array([n & 255, (n >>> 8) & 255, (n >>> 16) & 255, n >>> 24]);
  const u16le = (n) => new Uint8Array([n & 255, n >>> 8]);
  const read = async (blob, start, end) => new Uint8Array(await blob.slice(start, end).arrayBuffer());
  const text = (b, at, n) => String.fromCharCode(...b.subarray(at, at + n));

  const CRC_TABLE = new Uint32Array(256).map((_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  function crc32(bytes) {
    let c = 0xffffffff;
    for (const b of bytes) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  }

  // Each function returns the parts of the new file, or null when the
  // file doesn't look as expected (then it's left alone).
  const makers = [
    {
      // JPEG: FF D8, then a COM segment.
      test: (h) => h[0] === 0xff && h[1] === 0xd8 && h[2] === 0xff,
      async parts(file) {
        const t = enc.encode(randomText());
        const seg = new Uint8Array([0xff, 0xfe, 0, t.length + 2, ...t]);
        return [file.slice(0, 2), seg, file.slice(2)];
      },
    },
    {
      // PNG: signature (8) + IHDR chunk (25), then a tEXt chunk.
      test: (h) => text(h, 1, 3) === "PNG" && text(h, 12, 4) === "IHDR",
      async parts(file) {
        const data = enc.encode("Comment\0" + randomText());
        const typeAndData = new Uint8Array([...enc.encode("tEXt"), ...data]);
        const chunk = [u32be(data.length), typeAndData, u32be(crc32(typeAndData))];
        return [file.slice(0, 33), ...chunk, file.slice(33)];
      },
    },
    {
      // GIF: a comment extension (21 FE, one sub-block, 00) before the
      // final trailer byte (3B).
      test: (h) => text(h, 0, 4) === "GIF8",
      async parts(file) {
        const last = await read(file, file.size - 1, file.size);
        if (last[0] !== 0x3b) return null;
        const t = enc.encode(randomText());
        return [file.slice(0, file.size - 1), new Uint8Array([0x21, 0xfe, t.length, ...t, 0, 0x3b])];
      },
    },
    {
      test: (h) => text(h, 0, 4) === "RIFF" && text(h, 8, 4) === "WEBP",
      parts: webpParts,
    },
    {
      // PDF: a comment line just before the last %%EOF. Everything before
      // it stays at the same position, so the PDF's index stays correct.
      test: (h) => text(h, 0, 5) === "%PDF-",
      async parts(file) {
        const tailStart = Math.max(0, file.size - 2048);
        const tail = text(await read(file, tailStart, file.size), 0, file.size - tailStart);
        const at = tail.lastIndexOf("%%EOF");
        if (at === -1) return null;
        const pos = tailStart + at;
        return [file.slice(0, pos), enc.encode("%" + randomText() + "\n"), file.slice(pos)];
      },
    },
    {
      // MP4 family: an empty "free" box at the end. Only when every box
      // has its own size (a last box marked "until end of file" would
      // swallow the new one).
      test: (h) => ["ftyp", "moov", "wide", "free", "mdat", "skip"].includes(text(h, 4, 4)),
      async parts(file) {
        let pos = 0;
        while (pos + 8 <= file.size) {
          const head = await read(file, pos, pos + 16);
          const view = new DataView(head.buffer);
          let size = view.getUint32(0);
          if (size === 1) size = Number(view.getBigUint64(8));
          if (size < 8) return null; // 0 = to the end of the file, or damaged
          pos += size;
        }
        if (pos !== file.size) return null;
        const t = enc.encode(randomText());
        return [file, u32be(8 + t.length), enc.encode("free"), t];
      },
    },
    {
      // MP3: an ID3v2.3 tag holding one comment frame, at the start.
      test: (h, file) => /\.mp3$/i.test(file.name) && (text(h, 0, 3) === "ID3" || (h[0] === 0xff && (h[1] & 0xe0) === 0xe0)),
      async parts(file) {
        // Comment frame: encoding 0 (Latin-1), language "und", empty
        // description, then the text.
        const body = new Uint8Array([0, ...enc.encode("und"), 0, ...enc.encode(randomText())]);
        const frame = new Uint8Array([...enc.encode("COMM"), ...u32be(body.length), 0, 0, ...body]);
        const n = frame.length; // under 128, so the "syncsafe" size is just n
        const header = new Uint8Array([...enc.encode("ID3"), 3, 0, 0, 0, 0, 0, n]);
        return [header, frame, file];
      },
    },
    {
      // Zip (and Word, Excel, PowerPoint): the archive comment, which sits
      // at the very end, after the end-of-archive record.
      test: (h) => h[0] === 0x50 && h[1] === 0x4b && h[2] === 3 && h[3] === 4,
      async parts(file) {
        const tailStart = Math.max(0, file.size - 65557);
        const tail = await read(file, tailStart, file.size);
        for (let i = tail.length - 22; i >= 0; i--) {
          if (tail[i] === 0x50 && tail[i + 1] === 0x4b && tail[i + 2] === 5 && tail[i + 3] === 6) {
            const oldLen = tail[i + 20] | (tail[i + 21] << 8);
            if (i + 22 + oldLen !== tail.length) continue; // not the real record
            const t = enc.encode(randomText());
            const eocd = tailStart + i;
            // Replaces any existing comment.
            return [file.slice(0, eocd + 20), u16le(t.length), t];
          }
        }
        return null;
      },
    },
  ];

  // WebP: extra chunks are only allowed in the "extended" format (with a
  // VP8X header). Plain files get one first, built from the image size.
  async function webpParts(file) {
    const all = new Uint8Array(await file.arrayBuffer()); // WebP files are small enough
    const first = text(all, 12, 4);
    const t = enc.encode(randomText());
    const extra = new Uint8Array([...enc.encode("RAND"), ...u32le(t.length), ...t]); // even length
    let body;
    if (first === "VP8X") {
      body = [all.subarray(12), extra];
    } else {
      let w, h, alpha = false;
      const d = all.subarray(20);
      if (first === "VP8L") {
        if (d[0] !== 0x2f) return null;
        const bits = d[1] | (d[2] << 8) | (d[3] << 16) | (d[4] << 24);
        w = (bits & 0x3fff) + 1;
        h = ((bits >>> 14) & 0x3fff) + 1;
        alpha = ((bits >>> 28) & 1) === 1;
      } else if (first === "VP8 ") {
        if (d[3] !== 0x9d || d[4] !== 0x01 || d[5] !== 0x2a) return null;
        w = (d[6] | (d[7] << 8)) & 0x3fff;
        h = (d[8] | (d[9] << 8)) & 0x3fff;
      } else {
        return null;
      }
      const vp8x = new Uint8Array(18);
      vp8x.set(enc.encode("VP8X"), 0);
      vp8x.set(u32le(10), 4);
      vp8x[8] = alpha ? 0x10 : 0;
      vp8x.set([(w - 1) & 255, ((w - 1) >> 8) & 255, (w - 1) >> 16], 12);
      vp8x.set([(h - 1) & 255, ((h - 1) >> 8) & 255, (h - 1) >> 16], 15);
      body = [vp8x, all.subarray(12), extra];
    }
    const size = 4 + body.reduce((s, p) => s + p.length, 0);
    return [enc.encode("RIFF"), u32le(size), enc.encode("WEBP"), ...body];
  }

  SU.addProcessor({
    name: "unique",
    order: 45, // after everything that changes the bytes, before file dates
    wants: (file) => SU.settings.removeMetadata && SU.settings.meta.fpUnique && file.size > 0,
    async run(file) {
      const head = await read(file, 0, 32);
      const maker = makers.find((m) => m.test(head, file));
      if (!maker) return file;
      try {
        const parts = await maker.parts(file);
        if (!parts) return file;
        return new File(parts, file.name, { type: file.type, lastModified: Date.now() });
      } catch (err) {
        console.warn("[SuperUploader] couldn't make this upload unique", err);
        return file;
      }
    },
  });
})();
