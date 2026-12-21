// Removes hidden metadata from files before they upload.
// Each file type has its own cleaner (meta-jpeg.js, meta-png.js...).
// Cleaning happens on the file's bytes, so photos aren't re-saved and
// keep their full quality.

(function () {
  SU.cleaners = [];

  // Types that can hold personal metadata but have no cleaner yet.
  const UNCLEANABLE = /\.(heic|heif|tiff?|dng|avif|cr2|nef|arw)$/i;

  SU.addCleaner = (cleaner) => SU.cleaners.push(cleaner);

  // The cleaner for this file's type. The name and the contents must agree,
  // except that photos and PDFs are recognized by their contents alone
  // (in case they were renamed).
  function cleanerFor(file, bytes) {
    return (
      SU.cleaners.find((c) => c.extensions.test(file.name) && c.matches(bytes, file)) ||
      SU.cleaners.find((c) => c.byContents && c.matches(bytes, file))
    );
  }

  function mightClean(file) {
    return SU.cleaners.some((c) => c.extensions.test(file.name)) || UNCLEANABLE.test(file.name);
  }

  // What happens when a file can't be cleaned. Replaced by the
  // "If metadata can't be removed" setting (meta-failure.js).
  SU.metaFailed = SU.metaFailed || (async (file, reason) => {
    SU.say(`Couldn't remove hidden info from ${file.name} because ${reason}.`);
    return file;
  });

  SU.addProcessor({
    name: "metadata",
    order: 30,
    wants: (file) => SU.settings.removeMetadata && mightClean(file),
    async run(file, ctx) {
      if (file.size === 0) return file; // empty files have no metadata to remove
      const bytes = new Uint8Array(await file.arrayBuffer());
      const cleaner = cleanerFor(file, bytes);
      if (!cleaner) {
        if (UNCLEANABLE.test(file.name)) {
          return SU.metaFailed(file, "this file type isn't supported yet", ctx);
        }
        // Looks like a supported type by name, but the contents don't match.
        return SU.metaFailed(file, "it's password-protected or damaged", ctx);
      }
      try {
        const cleaned = await cleaner.clean(bytes, SU.settings.meta, file);
        if (!cleaned) return file; // nothing to remove
        // A fresh "last modified" date, so the original one isn't shared.
        return new File([cleaned], file.name, { type: file.type, lastModified: Date.now() });
      } catch (err) {
        console.warn("[SuperUploader]", err);
        return SU.metaFailed(file, err.reason || "the file couldn't be read", ctx);
      }
    },
  });

  // Helper for cleaners: an error with a reason the user can understand.
  SU.cleanError = function (reason) {
    const err = new Error(reason);
    err.reason = reason;
    return err;
  };

  // Do any of the "remove" options for photos apply?
  SU.photoOptionsOn = (o) => o.photoLocation || o.photoCamera || o.photoDates;
})();
