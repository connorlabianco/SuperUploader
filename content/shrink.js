// Shrinks images that are over a site's size limit, after asking.
// Tries lower quality first, then smaller dimensions, until it fits.

(function () {
  const QUALITY = {
    high: [0.9, 0.85, 0.8],
    medium: [0.8, 0.72, 0.65],
    low: [0.65, 0.55, 0.45],
  };
  const STEPS = [1, 0.85, 0.72, 0.6, 0.5, 0.4, 0.3, 0.2];
  const IMAGE = /^image\/(jpeg|png|webp|bmp)$/;

  async function shrink(file, limit) {
    const qualities = QUALITY[SU.settings.imageQuality] || QUALITY.high;
    // Start near the size likely to fit, instead of trying full size first.
    const start = Math.min(1, Math.sqrt(limit / file.size) * 1.6);
    for (const step of STEPS) {
      const scale = start * step;
      for (const q of qualities) {
        const blob = await SU.imageToJpeg(file, q, scale);
        if (blob.size <= limit * 0.98) return blob;
      }
    }
    return null;
  }

  SU.addProcessor({
    name: "shrink",
    order: 20,
    wants: () => SU.settings.shrink,
    async run(file, ctx) {
      if (!ctx.input || ctx.zipping) return file;
      if (ctx.sizeLimit === undefined) ctx.sizeLimit = SU.findSizeLimit(ctx.input);
      const limit = ctx.sizeLimit;
      if (!limit || file.size <= limit) return file;

      if (!IMAGE.test(file.type)) {
        SU.say(`${file.name} is ${SU.formatSize(file.size)}, over this site's ${SU.formatSize(limit)} limit.`);
        return file;
      }
      if (SU.settings.shrinkMode === "ask") {
        const yes = await SU.askEach(
          ctx,
          "shrink",
          `${file.name} is ${SU.formatSize(file.size)}. The limit is ${SU.formatSize(limit)}. Shrink it?`
        );
        if (!yes) return null;
      }
      const blob = await shrink(file, limit);
      if (!blob) {
        SU.say(`Couldn't shrink ${file.name} enough, so it wasn't uploaded.`);
        return null;
      }
      const name = file.name.replace(/\.[^.]+$/, "") + ".jpg";
      return new File([blob], name, { type: "image/jpeg", lastModified: Date.now() });
    },
  });
})();
