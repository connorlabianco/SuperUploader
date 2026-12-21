// For sites that truly accept only one file: says so, and offers to put
// all the files into one upload instead when that's possible.

(function () {
  // Does the upload box accept this file name / type?
  // (Full version with conversions lives in convert.js.)
  function accepts(input, name, type) {
    if (SU.accepts) return SU.accepts(input.accept, name, type);
    return !input.accept;
  }

  SU.onlyOneFile = async function (input, files, ctx) {
    // "OK" (keep the one file the site took) comes first, so Enter and Esc
    // never replace it by accident.
    const options = [{ key: "ok", label: "OK" }];

    if (SU.makeZip && accepts(input, "files.zip", "application/zip")) {
      options.push({ key: "zip", label: `Zip all ${files.length}` });
    }
    const allImages = files.every((f) => f.type.startsWith("image/"));
    if (
      SU.imagesToPdf &&
      SU.settings.convert.imagesToPdf &&
      allImages &&
      accepts(input, "images.pdf", "application/pdf")
    ) {
      options.push({ key: "pdf", label: "Combine into one PDF" });
    }
    const choice = await SU.ui.ask(
      `This site only accepts 1 file, so only ${files[0].name} was added.`,
      options,
      "ok"
    );

    if (choice === "zip") SU.setFiles(input, [await SU.makeZip(files, ctx)]);
    if (choice === "pdf") SU.setFiles(input, [await SU.imagesToPdf(files)]);
  };
})();
