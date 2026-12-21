// Converts iPhone photos (HEIC) to JPG. The HEIC decoder runs in
// SuperUploader's sandboxed tools page (see content/sandbox.js), since it
// needs features content scripts aren't allowed to use.

(function () {
  async function heicToJpeg(file) {
    const buf = await file.arrayBuffer();
    const out = await SU.sandbox("heic", { buf }, [buf]);
    return new Blob([out], { type: "image/jpeg" });
  }

  SU.addConverter({
    setting: "heic",
    label: "JPG",
    ext: ".jpg",
    type: "image/jpeg",
    from: (f) => /\.(heic|heif)$/i.test(f.name) || /^image\/hei[cf]/.test(f.type),
    run: heicToJpeg,
  });
})();
