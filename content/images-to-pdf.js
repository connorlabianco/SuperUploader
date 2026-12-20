// Combines images into one PDF, one image per page. Used when a site takes
// only one file, or only takes PDFs.

(function () {
  SU.imagesToPdf = async function (files, name) {
    await SU.loadLib("pdflib");
    const doc = await PDFLib.PDFDocument.create();
    for (const file of files) {
      let img;
      if (/^image\/(jpe?g|png)$/.test(file.type) && !(await hasRotation(file))) {
        const bytes = new Uint8Array(await file.arrayBuffer());
        img = file.type === "image/png" ? await doc.embedPng(bytes) : await doc.embedJpg(bytes);
      } else {
        // Other types, and rotated photos: redraw as an upright JPG first.
        const jpg = await SU.imageToJpeg(file);
        img = await doc.embedJpg(new Uint8Array(await jpg.arrayBuffer()));
      }
      const page = doc.addPage([img.width, img.height]);
      page.drawImage(img, { x: 0, y: 0, width: img.width, height: img.height });
    }
    const bytes = await doc.save();
    const fileName = name || (files.length === 1 ? files[0].name.replace(/\.[^.]+$/, "") : "images") + ".pdf";
    return new File([bytes], fileName, { type: "application/pdf" });
  };

  // Does this JPEG have a rotation tag other than "upright"?
  async function hasRotation(file) {
    if (file.type !== "image/jpeg") return false;
    const b = new Uint8Array(await file.slice(0, 65536).arrayBuffer());
    for (let i = 2; i < b.length - 10; ) {
      if (b[i] !== 0xff) return false;
      const len = (b[i + 2] << 8) | b[i + 3];
      if (b[i + 1] === 0xe1 && String.fromCharCode(...b.subarray(i + 4, i + 8)) === "Exif") {
        return SU.exifOrientation ? SU.exifOrientation(b.subarray(i + 10, i + 2 + len)) !== 1 : true;
      }
      if (b[i + 1] === 0xda) return false;
      i += 2 + len;
    }
    return false;
  }

  // Single images a site won't take, when it does take PDFs.
  SU.addConverter({
    setting: "imagesToPdf",
    label: "PDF",
    ext: ".pdf",
    type: "application/pdf",
    from: (f) => /^image\/(jpeg|png|webp|gif|bmp)$/.test(f.type),
    run: (f) => SU.imagesToPdf([f]),
  });
})();
