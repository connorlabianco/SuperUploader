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
      if (!ctx.input || ctx.zipping || SU.accepts(ctx.accept, file.name, file.type)) return file;

      const conv = SU.converters.find(
        (c) =>
          SU.settings.convert[c.setting] &&
          c.from(file) &&
          SU.accepts(ctx.accept, "x" + c.ext, c.type)
      );
      if (!conv) return file; // nothing we can do; the site will say it's not accepted

      if (SU.settings.convertMode === "ask") {
        const yes = await SU.askEach(
          ctx,
          "convert",
          `${file.name} isn't accepted here. Convert it to ${conv.label}?`
        );
        if (!yes) return null;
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
