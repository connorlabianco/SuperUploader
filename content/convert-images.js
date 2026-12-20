// Converts PNG and WebP (and GIF/BMP) images to JPG, using the browser's
// own image tools.

(function () {
  // Draws an image on a white background (JPG has no transparency) and
  // saves it as JPG. Rotation from the photo is applied to the pixels.
  SU.imageToJpeg = async function (blob, quality = 0.92, scale = 1) {
    const bitmap = await createImageBitmap(blob, { imageOrientation: "from-image" });
    const w = Math.max(1, Math.round(bitmap.width * scale));
    const h = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = new OffscreenCanvas(w, h);
    const g = canvas.getContext("2d");
    g.fillStyle = "#fff";
    g.fillRect(0, 0, w, h);
    g.drawImage(bitmap, 0, 0, w, h);
    bitmap.close();
    return canvas.convertToBlob({ type: "image/jpeg", quality });
  };

  SU.addConverter({
    setting: "pngWebp",
    label: "JPG",
    ext: ".jpg",
    type: "image/jpeg",
    from: (f) => /^image\/(png|webp|gif|bmp)$/.test(f.type) || /\.(png|webp|gif|bmp)$/i.test(f.name),
    run: (f) => SU.imageToJpeg(f),
  });
})();
