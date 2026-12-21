// Converts files a site won't accept into a type it does, after asking
// (Yes / Yes to all / Skip). Each conversion lives in its own file and
// registers here.

(function () {
  SU.converters = [];
  SU.addConverter = (c) => SU.converters.push(c);

  const extOf = (name) => (name.match(/\.[^.]+$/) || [""])[0].toLowerCase();

  // Same check the browser uses for an upload box's "accept" attribute.
  SU.accepts = function (accept, name, type) {
    if (!accept || !accept.trim()) return true;
    const ext = extOf(name);
    type = (type || "").toLowerCase();
    return accept
      .split(",")
      .map((t) => t.trim().toLowerCase())
      .filter(Boolean)
      .some((t) =>
        t.startsWith(".")
          ? t === ext || (t === ".jpg" && ext === ".jpeg") || (t === ".jpeg" && ext === ".jpg")
          : t.endsWith("/*")
          ? type.startsWith(t.slice(0, -1))
          : t === type
      );
  };

  const renamed = (name, ext) => name.replace(/\.[^.]+$/, "") + ext;

  SU.addProcessor({
    name: "convert",
    order: 10,
    wants: () => SU.converters.length > 0,
    async run(file, ctx) {
      if (ctx.zipping) return file;
      // Metadata can't be removed from HEIC files, so when removal is on they
      // are converted to JPG first (also on drop zones, where nothing else
      // would convert them). Otherwise they would be blocked.
      const needsCleaning = SU.settings.removeMetadata && /\.(heic|heif)$/i.test(file.name);
      const accepted = !ctx.input || SU.accepts(ctx.accept, file.name, file.type);
      if (accepted && !needsCleaning) return file;

      const conv = SU.converters.find(
        (c) =>
          SU.settings.convert[c.setting] &&
          c.from(file) &&
          (!ctx.input || SU.accepts(ctx.accept, "x" + c.ext, c.type))
      );
      if (!conv) return file; // nothing we can do; the site will say it's not accepted

      if (SU.settings.convertMode === "ask") {
        const yes = await SU.askEach(
          ctx,
          "convert",
          accepted
            ? `${file.name} can't have its hidden info removed as it is. Convert it to ${conv.label} first?`
            : `${file.name} isn't accepted here. Convert it to ${conv.label}?`
        );
        // Skipped: a file the site accepts goes on as it is, and the
        // metadata step decides (by the user's setting) what happens to it.
        if (!yes) return accepted ? file : null;
      }
      try {
        const data = await conv.run(file);
        return new File([data], renamed(file.name, conv.ext), { type: conv.type, lastModified: Date.now() });
      } catch (err) {
        console.warn("[SuperUploader]", err);
        SU.say(`Couldn't convert ${file.name}, so it wasn't uploaded.`);
        return null;
      }
    },
  });
})();
