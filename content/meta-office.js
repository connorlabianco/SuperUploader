// Word, Excel and PowerPoint metadata. These files are zip archives of XML
// files. With "author and details" on, this does what Word's own "Remove
// personal information" does, and a bit more:
// - empties author, last saved by, title, subject, keywords, description,
//   category and status (docProps/core.xml), and company, manager,
//   template name and hyperlink base (docProps/app.xml);
// - deletes custom properties and the preview picture;
// - replaces names on comments, tracked changes and their people lists
//   with "Author", so comments stay but don't say who wrote them;
// - removes the folder path of the template (Word) and of the file
//   itself (Excel), which usually include the user's name.
// Optionally removes comments and tracked changes from Word documents.
//
// Fingerprints ("unique IDs" and "app names" options):
// - Word's revision IDs (rsids) mark each editing session and are shared
//   by every document edited in it, so they can link files together.
//   Removed. Paragraph and comment IDs are renumbered 1, 2, 3... instead
//   of removed, because comment replies point to them.
// - PowerPoint's slide and shape creation IDs, Excel's revision IDs and
//   person IDs, and Word's document IDs and document variables.
// - The app name and version (Application, AppVersion).

(function () {
  const dec = new TextDecoder();
  const enc = new TextEncoder();
  const ANON = "Author";

  // Empties an XML element's text: <dc:creator>Jane</dc:creator> -> <dc:creator></dc:creator>
  const emptyTag = (xml, tag) =>
    xml.replace(new RegExp(`(<${tag}(\\s[^>]*)?>)[\\s\\S]*?(</${tag}>)`, "g"), "$1$3");
  // Removes an element entirely.
  const dropTag = (xml, tag) =>
    xml
      .replace(new RegExp(`<${tag}(\\s[^>]*)?>[\\s\\S]*?</${tag}>`, "g"), "")
      .replace(new RegExp(`<${tag}(\\s[^>]*)?/>`, "g"), "");

  const CORE_DETAILS = ["dc:creator", "cp:lastModifiedBy", "dc:title", "dc:subject", "cp:keywords",
    "dc:description", "cp:category", "cp:contentStatus", "dc:identifier"];

  function cleanCore(xml, o) {
    if (o.docAuthor) for (const tag of CORE_DETAILS) xml = emptyTag(xml, tag);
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
      for (const tag of ["Company", "Manager", "Template", "HyperlinkBase"]) xml = emptyTag(xml, tag);
    }
    if (o.docDates) xml = xml.replace(/<TotalTime>\d+<\/TotalTime>/, "<TotalTime>0</TotalTime>");
    return xml;
  }

  // Names and IDs of people, wherever they appear: on comments, tracked
  // changes, and the lists of people Word, Excel and PowerPoint keep.
  function anonymize(xml, path) {
    xml = xml
      .replace(/(\s\w+:author)="[^"]*"/g, `$1="${ANON}"`)   // w:author, w15:author
      .replace(/(\s\w+:initials)="[^"]*"/g, '$1="A"')
      .replace(/(\s\w+:userId)="[^"]*"/g, '$1=""')
      .replace(/<w15:presenceInfo\b[^>]*\/>/g, "")
      // <p:cmAuthor name=".." initials="..">, <person displayName="..">, <p188:author name="..">
      .replace(/<((?:\w+:)?(?:cmAuthor|author|person))\b([^>]*)>/g, (tag, name, attrs) =>
        `<${name}${attrs
          .replace(/(\s(?:name|displayName))="[^"]*"/g, `$1="${ANON}"`)
          .replace(/(\sinitials)="[^"]*"/g, '$1="A"')
          .replace(/(\s(?:userId|providerId))="[^"]*"/g, '$1=""')}>`);
    // Excel's classic comments list their authors as text.
    if (/^xl\/comments\d*\.xml$/.test(path)) xml = xml.replace(/<author>[^<]*<\/author>/g, `<author>${ANON}</author>`);
    return xml;
  }

  // --- Fingerprints -----------------------------------------------------

  // Gives every random ID a plain number, the same in every part of the
  // file, so the links between parts still work.
  function makeRenumberer() {
    const map = new Map();
    let next = 1;
    const hex = (v) => {
      if (!map.has(v)) map.set(v, (next++).toString(16).toUpperCase().padStart(8, "0"));
      return map.get(v);
    };
    const guids = new Map();
    const guid = (v) => {
      if (!guids.has(v)) guids.set(v, `{00000000-0000-4000-8000-${String(guids.size + 1).padStart(12, "0")}}`);
      return guids.get(v);
    };
    return (xml) =>
      xml
        .replace(/(\s\w+:(?:paraId|paraIdParent|textId|durableId))="([0-9A-Fa-f]{8})"/g, (m, attr, v) => `${attr}="${hex(v.toUpperCase())}"`)
        // Excel people and the comments that point to them.
        .replace(/<person\b[^>]*>/g, (tag) =>
          tag.replace(/(\sid)="(\{[0-9A-Fa-f-]{36}\})"/, (m, attr, v) => `${attr}="${guid(v.toUpperCase())}"`))
        .replace(/(\spersonId)="(\{[0-9A-Fa-f-]{36}\})"/g, (m, attr, v) => `${attr}="${guid(v.toUpperCase())}"`);
  }

  function removeIds(xml) {
    return xml
      // Word: revision session IDs, document IDs, document variables
      .replace(/\sw:rsid\w*="[^"]*"/g, "")
      .replace(/<w:rsids>[\s\S]*?<\/w:rsids>/g, "")
      .replace(/<w1[45]:docId\b[^>]*\/>/g, "")
      .replace(/<w:docVars>[\s\S]*?<\/w:docVars>/g, "")
      // Excel: revision IDs and object IDs
      .replace(/\sxr\d*:uid="[^"]*"/g, "")
      .replace(/<xr:revisionPtr\b[^>]*\/>/g, "")
      // PowerPoint (and charts and tables): creation and modification IDs,
      // each in its own extension block. Empty extension lists go too.
      .replace(/<(\w+):ext\b[^>]*>\s*<\w+:(?:creationId|modId|rowId|colId)\b[^>]*\/>\s*<\/\1:ext>/g, "")
      .replace(/<(\w+):extLst>\s*<\/\1:extLst>/g, "")
      .replace(/<(\w+):extLst\/>/g, "");
  }

  const removeAppName = (xml) => xml.replace(/<(Application|AppVersion)>[^<]*<\/\1>/g, "<$1></$1>");

  // Dates on comments and tracked changes (they're optional in Word).
  const dropChangeDates = (xml) => xml.replace(/\s\w+:date(?:Utc)?="[^"]*"/g, "");

  // Removes comments and accepts tracked changes in a Word document.
  function cleanDocument(xml) {
    return xml
      .replace(/<w:commentRangeStart\b[^>]*\/>/g, "")
      .replace(/<w:commentRangeEnd\b[^>]*\/>/g, "")
      .replace(/<w:r\b[^>]*>(?:(?!<\/w:r>)[\s\S])*?<w:commentReference\b[^>]*\/>[\s\S]*?<\/w:r>/g, "")
      .replace(/<w:(del|ins)\b[^>]*\/>/g, "")                         // self-closing change marks
      .replace(/<w:del\b(?![^>]*\/>)[^>]*>[\s\S]*?<\/w:del>/g, "")      // deleted text: gone
      .replace(/<w:ins\b(?![^>]*\/>)[^>]*>([\s\S]*?)<\/w:ins>/g, "$1")  // inserted text: kept
      .replace(/<w:(rPr|pPr|sectPr|tblPr|trPr|tcPr)Change\b[^>]*>[\s\S]*?<\/w:\1Change>/g, "");
  }

  // --- Removing a whole part from the package -------------------------
  // A part is listed in [Content_Types].xml and pointed to from a .rels
  // file; both have to go too, or Office reports the file as damaged.

  function resolve(relsPath, target) {
    if (target.startsWith("/")) return target.slice(1);
    const base = relsPath.replace(/_rels\/[^/]*\.rels$/, "").split("/").filter(Boolean);
    for (const part of target.split("/")) {
      if (part === "..") base.pop();
      else if (part !== ".") base.push(part);
    }
    return base.join("/");
  }

  function removeParts(entries, shouldRemove) {
    const gone = new Set();
    for (const relsPath of Object.keys(entries)) {
      if (!relsPath.endsWith(".rels")) continue;
      let xml = dec.decode(entries[relsPath]);
      const before = xml;
      xml = xml.replace(/<Relationship\b[^>]*\/>/g, (rel) => {
        const type = (rel.match(/\sType="([^"]*)"/) || [])[1] || "";
        const target = (rel.match(/\sTarget="([^"]*)"/) || [])[1] || "";
        const external = /TargetMode="External"/.test(rel);
        const path = external ? null : resolve(relsPath, target);
        if (!shouldRemove(type, path)) return rel;
        if (path) gone.add(path);
        return "";
      });
      if (xml !== before) entries[relsPath] = enc.encode(xml);
    }
    for (const path of gone) delete entries[path];
    if (entries["[Content_Types].xml"] && gone.size) {
      let ct = dec.decode(entries["[Content_Types].xml"]);
      for (const path of gone) {
        ct = ct.replace(new RegExp(`<Override\\b[^>]*PartName="/${path.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}"[^>]*/>`, "g"), "");
      }
      entries["[Content_Types].xml"] = enc.encode(ct);
    }
  }

  const PRIVATE_PARTS = /\/(custom-properties|metadata\/thumbnail|attachedTemplate)$/;

  async function clean(bytes, o, file) {
    if (!o.docAuthor && !o.docDates && !o.docComments && !o.fpIds && !o.fpTools) return null;
    await SU.loadLib("fflate");
    let entries;
    try {
      entries = fflate.unzipSync(bytes);
    } catch {
      throw SU.cleanError("it's damaged or password-protected");
    }
    const edit = (path, fn) => {
      if (entries[path]) entries[path] = enc.encode(fn(dec.decode(entries[path]), path));
    };
    const editAllXml = (fn) => {
      for (const path of Object.keys(entries)) if (/\.xml$/.test(path)) edit(path, fn);
    };

    edit("docProps/core.xml", (x) => cleanCore(x, o));
    edit("docProps/app.xml", (x) => cleanApp(x, o));

    if (o.docAuthor) {
      // Custom properties, the preview picture (it can show an older
      // version of the document) and the link to the template's folder.
      removeParts(entries, (type) => PRIVATE_PARTS.test(type));
      edit("word/settings.xml", (x) => x.replace(/<w:attachedTemplate\b[^>]*\/>/g, ""));
      // Excel saves the folder the file was last saved in.
      edit("xl/workbook.xml", (x) =>
        x
          .replace(/<mc:AlternateContent\b[^>]*>(?:(?!<\/mc:AlternateContent>)[\s\S])*?x15ac:absPath[\s\S]*?<\/mc:AlternateContent>/g, "")
          .replace(/<x15ac:absPath\b[^>]*\/>/g, ""));
      editAllXml(anonymize);
    }
    if (o.docDates) {
      for (const path of Object.keys(entries)) {
        if (/^word\/(document|comments\w*|footnotes|endnotes|header\d*|footer\d*)\.xml$/.test(path)) edit(path, dropChangeDates);
      }
    }

    if (o.fpIds) {
      const renumber = makeRenumberer();
      editAllXml((x) => renumber(removeIds(x)));
    }
    if (o.fpTools) edit("docProps/app.xml", removeAppName);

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
