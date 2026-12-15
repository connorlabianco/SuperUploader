// PDF metadata: removes author, title, subject, keywords, the app that
// made it, dates, and the XMP metadata block. Uses the pdf-lib library.

(function () {
  async function clean(bytes, o) {
    if (!o.pdfInfo && !o.pdfDates) return null;
    await SU.loadLib("pdflib");
    const { PDFDocument, PDFName } = PDFLib;

    let doc;
    try {
      doc = await PDFDocument.load(bytes, { updateMetadata: false });
    } catch (err) {
      if (/encrypt/i.test(String(err))) throw SU.cleanError("it's password-protected");
      throw SU.cleanError("it's damaged or uses features that can't be read");
    }

    const info = doc.getInfoDict();
    const remove = [];
    if (o.pdfInfo) remove.push("Title", "Author", "Subject", "Keywords", "Creator", "Producer");
    if (o.pdfDates) remove.push("CreationDate", "ModDate");
    for (const key of remove) info.delete(PDFName.of(key));

    // XMP repeats the same details in another format.
    doc.catalog.delete(PDFName.of("Metadata"));

    return doc.save({ updateFieldAppearances: false });
  }

  SU.addCleaner({
    name: "pdf",
    extensions: /\.pdf$/i,
    matches: (b) => b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46, // %PDF
    byContents: true,
    clean,
  });
})();
