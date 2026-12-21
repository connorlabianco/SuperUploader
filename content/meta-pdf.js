// PDF metadata: removes the document info (author, title, subject,
// keywords, the app that made it, custom fields, dates), the XMP metadata
// block, apps' private data, and the author names on comments. Then drops
// every object nothing points to any more: a PDF that was saved several
// times keeps old versions of its info, and those would still be in the
// file. With "unique IDs" on, the file ID is removed too. Uses the pdf-lib library.

(function () {
  async function clean(bytes, o) {
    if (!o.pdfInfo && !o.pdfDates && !o.fpIds) return null;
    await SU.loadLib("pdflib");
    const { PDFDocument, PDFName, PDFRef, PDFDict, PDFArray, PDFStream } = PDFLib;
    const N = (s) => PDFName.of(s);

    let doc;
    try {
      doc = await PDFDocument.load(bytes, { updateMetadata: false });
    } catch (err) {
      if (/encrypt/i.test(String(err))) throw SU.cleanError("it's password-protected");
      throw SU.cleanError("it's damaged or uses features that can't be read");
    }
    const ctx = doc.context;

    // Document info: with "info" on, every field goes, including custom
    // ones apps add (Company, SourceModified...). Dates follow their own option.
    const info = doc.getInfoDict();
    const DATES = ["CreationDate", "ModDate"];
    for (const key of info.keys()) {
      const name = key.decodeText();
      if (DATES.includes(name) ? o.pdfDates : o.pdfInfo) info.delete(key);
    }

    // XMP repeats the same details in another format, on the document and
    // on single pages. PieceInfo is private data from apps like Illustrator.
    const pages = doc.getPages().map((p) => p.node);
    for (const node of [doc.catalog, ...pages]) {
      node.delete(N("Metadata"));
      if (o.pdfInfo) node.delete(N("PieceInfo"));
    }

    // Comments and markups carry their author's name in /T (on form fields
    // /T is the field's name, so those are left alone).
    for (const page of pages) {
      const annots = page.lookup(N("Annots"));
      if (!(annots instanceof PDFArray)) continue;
      for (const a of annots.asArray()) {
        const annot = a instanceof PDFRef ? ctx.lookup(a) : a;
        if (!(annot instanceof PDFDict)) continue;
        if (annot.get(N("Subtype")) === N("Widget")) continue;
        if (o.pdfInfo) annot.delete(N("T"));
        if (o.pdfDates) {
          annot.delete(N("M"));
          annot.delete(N("CreationDate"));
        }
      }
    }

    // The file ID is made from details like the file path and save time.
    if (o.pdfInfo || o.fpIds) delete ctx.trailerInfo.ID;

    dropUnreachable(ctx, { PDFRef, PDFDict, PDFArray, PDFStream });
    return doc.save({ updateFieldAppearances: false });
  }

  // Keeps only objects reachable from the document, so old copies of the
  // info, XMP left from earlier saves, and anything else orphaned is gone.
  function dropUnreachable(ctx, { PDFRef, PDFDict, PDFArray, PDFStream }) {
    const seen = new Set();
    const stack = [ctx.trailerInfo.Root, ctx.trailerInfo.Info, ctx.trailerInfo.Encrypt].filter(Boolean);
    while (stack.length) {
      let obj = stack.pop();
      if (obj instanceof PDFRef) {
        if (seen.has(obj.tag)) continue;
        seen.add(obj.tag);
        obj = ctx.lookup(obj);
      }
      if (obj instanceof PDFStream) obj = obj.dict;
      if (obj instanceof PDFDict) for (const [, v] of obj.entries()) stack.push(v);
      else if (obj instanceof PDFArray) for (const v of obj.asArray()) stack.push(v);
    }
    for (const [ref] of ctx.enumerateIndirectObjects()) {
      if (!seen.has(ref.tag)) ctx.delete(ref);
    }
  }

  SU.addCleaner({
    name: "pdf",
    extensions: /\.pdf$/i,
    matches: (b) => b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46, // %PDF
    byContents: true,
    clean,
  });
})();
