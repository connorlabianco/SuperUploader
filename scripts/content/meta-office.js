// Word, Excel and PowerPoint metadata. These files are zip archives;
// the metadata lives in docProps/core.xml and docProps/app.xml.
// Optionally removes comments and tracked changes from Word documents.

(function () {
  const dec = new TextDecoder();
  const enc = new TextEncoder();

  // Empties an XML element's text: <dc:creator>Jane</dc:creator> -> <dc:creator></dc:creator>
  const emptyTag = (xml, tag) =>
    xml.replace(new RegExp(`(<${tag}(\\s[^>]*)?>)[\\s\\S]*?(</${tag}>)`, "g"), "$1$3");
  // Removes an element entirely.
  const dropTag = (xml, tag) =>
    xml
      .replace(new RegExp(`<${tag}(\\s[^>]*)?>[\\s\\S]*?</${tag}>`, "g"), "")
      .replace(new RegExp(`<${tag}(\\s[^>]*)?/>`, "g"), "");

  function cleanCore(xml, o) {
    if (o.docAuthor) {
      xml = emptyTag(xml, "dc:creator");
      xml = emptyTag(xml, "cp:lastModifiedBy");
    }
    if (o.docDates) {
      xml = dropTag(xml, "dcterms:created");
      xml = dropTag(xml, "dcterms:modified");
      xml = dropTag(xml, "cp:lastPrinted");
      xml = emptyTag(xml, "cp:revision");
    }
    return xml;
  }

  function cleanApp(xml, o) {
    if (o.docAuthor) {
      xml = emptyTag(xml, "Company");
      xml = emptyTag(xml, "Manager");
    }
    if (o.docDates) xml = xml.replace(/<TotalTime>\d+<\/TotalTime>/, "<TotalTime>0</TotalTime>");
    return xml;
  }

  // Removes comments and accepts tracked changes in a Word document.
  function cleanDocument(xml) {
    return xml
      .replace(/<w:commentRangeStart\b[^>]*\/>/g, "")
      .replace(/<w:commentRangeEnd\b[^>]*\/>/g, "")
      .replace(/<w:r\b[^>]*>(?:(?!<\/w:r>)[\s\S])*?<w:commentReference\b[^>]*\/>[\s\S]*?<\/w:r>/g, "")
      .replace(/<w:del\b[^>]*>[\s\S]*?<\/w:del>/g, "")      // deleted text: gone
      .replace(/<w:ins\b[^>]*>([\s\S]*?)<\/w:ins>/g, "$1")  // inserted text: kept
      .replace(/<w:(rPr|pPr|sectPr|tblPr|trPr|tcPr)Change\b[^>]*>[\s\S]*?<\/w:\1Change>/g, "");
  }

  async function clean(bytes, o, file) {
    if (!o.docAuthor && !o.docDates && !o.docComments) return null;
    await SU.loadLib("fflate");
    let entries;
    try {
      entries = fflate.unzipSync(bytes);
    } catch {
      throw SU.cleanError("it's damaged or password-protected");
    }
    const edit = (path, fn) => {
      if (entries[path]) entries[path] = enc.encode(fn(dec.decode(entries[path])));
    };
    edit("docProps/core.xml", (x) => cleanCore(x, o));
    edit("docProps/app.xml", (x) => cleanApp(x, o));
    if (o.docComments && /\.doc[xm]$/i.test(file.name)) {
      edit("word/document.xml", cleanDocument);
      for (const path of Object.keys(entries)) {
        if (/^word\/comments\w*\.xml$/.test(path)) {
          edit(path, (x) => x.replace(/<w:comment\b[^>]*>[\s\S]*?<\/w:comment>/g, ""));
        }
      }
    }
    // A fixed date inside the zip, so it doesn't reveal when it was saved.
    const mtime = new Date(1980, 0, 1);
    const out = {};
    for (const [path, data] of Object.entries(entries)) out[path] = [data, { mtime }];
    return fflate.zipSync(out, { level: 6 });
  }

  SU.addCleaner({
    name: "office",
    extensions: /\.(docx|docm|xlsx|xlsm|pptx|pptm)$/i,
    matches: (b, file) =>
      b[0] === 0x50 && b[1] === 0x4b && /\.(docx|docm|xlsx|xlsm|pptx|pptm)$/i.test(file.name),
    clean,
  });
})();
