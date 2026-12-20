// Converts Word documents (.docx) to simple PDFs: text, headings and
// bullet points. Images, tables and complex layout aren't kept, which the
// settings page explains.

(function () {
  const W = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";

  // Reads paragraphs from document.xml: [{ text, style }]
  function readParagraphs(xml) {
    const doc = new DOMParser().parseFromString(xml, "application/xml");
    const out = [];
    for (const p of doc.getElementsByTagNameNS(W, "p")) {
      const styleEl = p.getElementsByTagNameNS(W, "pStyle")[0];
      const style = styleEl ? styleEl.getAttributeNS(W, "val") || "" : "";
      const bullet = p.getElementsByTagNameNS(W, "numPr").length > 0;
      let text = "";
      for (const node of p.getElementsByTagNameNS(W, "*")) {
        if (node.localName === "t") text += node.textContent;
        else if (node.localName === "tab") text += "    ";
        else if (node.localName === "br") text += "\n";
      }
      out.push({ text: (bullet ? "• " : "") + text, style });
    }
    return out;
  }

  function look(style) {
    if (/^title$/i.test(style)) return { size: 22, bold: true, gap: 12 };
    if (/heading\s*1$/i.test(style)) return { size: 17, bold: true, gap: 10 };
    if (/heading\s*[2-9]$/i.test(style)) return { size: 13.5, bold: true, gap: 8 };
    return { size: 11, bold: false, gap: 6 };
  }

  async function wordToPdf(file) {
    await Promise.all([SU.loadLib("fflate"), SU.loadLib("pdflib")]);
    const { PDFDocument, StandardFonts } = PDFLib;
    const entries = fflate.unzipSync(new Uint8Array(await file.arrayBuffer()), {
      filter: (f) => f.name === "word/document.xml",
    });
    if (!entries["word/document.xml"]) throw new Error("not a Word document");
    const paragraphs = readParagraphs(new TextDecoder().decode(entries["word/document.xml"]));

    const pdf = await PDFDocument.create();
    const regular = await pdf.embedFont(StandardFonts.Helvetica);
    const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
    // The built-in fonts only have Western characters; others become "?".
    const supported = new Set(regular.getCharacterSet());
    const safe = (s) => [...s].map((ch) => (supported.has(ch.codePointAt(0)) || ch === "\n" ? ch : "?")).join("");

    const PAGE_W = 612, PAGE_H = 792, MARGIN = 72;
    const maxW = PAGE_W - MARGIN * 2;
    let page = pdf.addPage([PAGE_W, PAGE_H]);
    let y = PAGE_H - MARGIN;

    function wrap(text, font, size) {
      const lines = [];
      for (const para of text.split("\n")) {
        let line = "";
        for (const word of para.split(/(\s+)/)) {
          const test = line + word;
          if (font.widthOfTextAtSize(test, size) > maxW && line.trim()) {
            lines.push(line.trimEnd());
            line = word.trimStart();
          } else {
            line = test;
          }
        }
        lines.push(line);
      }
      return lines;
    }

    for (const p of paragraphs) {
      const { size, bold: isBold, gap } = look(p.style);
      const font = isBold ? bold : regular;
      const lineH = size * 1.3;
      for (const line of wrap(safe(p.text), font, size)) {
        if (y - lineH < MARGIN) {
          page = pdf.addPage([PAGE_W, PAGE_H]);
          y = PAGE_H - MARGIN;
        }
        y -= lineH;
        page.drawText(line, { x: MARGIN, y, size, font });
      }
      y -= gap;
    }
    return pdf.save();
  }

  SU.addConverter({
    setting: "word",
    label: "PDF",
    ext: ".pdf",
    type: "application/pdf",
    from: (f) => /\.docx$/i.test(f.name),
    run: wordToPdf,
  });
})();
