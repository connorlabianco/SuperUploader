"""Builds test files with a unique marker planted in every metadata spot
we know of. Each marker is MK_<format>_<field>, so a recovered marker says
exactly which field leaked. Writes the files and markers.json to OUT."""
import io, json, os, struct, subprocess, sys, zipfile, zlib
from PIL import Image

OUT = None
MARKERS = {}

def mk(fmt, field):
    m = f"MK_{fmt}_{field}"
    MARKERS.setdefault(fmt, []).append(m)
    return m

# ---------------------------------------------------------------- TIFF/EXIF
def ifd(entries, start, next_ifd=0):
    """entries: list of (tag, type, count, bytes). Returns IFD bytes laid out
    at offset `start` (relative to TIFF header), values after the table."""
    n = len(entries)
    table = struct.pack("<H", n)
    data = b""
    data_off = start + 2 + n * 12 + 4
    for tag, typ, count, val in sorted(entries):
        if len(val) <= 4:
            table += struct.pack("<HHI", tag, typ, count) + val.ljust(4, b"\0")
        else:
            table += struct.pack("<HHII", tag, typ, count, data_off + len(data))
            data += val + (b"\0" if len(val) % 2 else b"")
    table += struct.pack("<I", next_ifd)
    return table + data

def ascii_(s):
    b = s.encode() + b"\0"
    return (2, len(b), b)

def utf16_(s):  # Windows XP* tags are UTF-16LE in BYTE arrays
    b = s.encode("utf-16-le") + b"\0\0"
    return (1, len(b), b)

def rational(n, d=1):
    return (5, 1, struct.pack("<II", n, d))

def build_exif(fmt, thumb_jpeg):
    """Full TIFF block: IFD0 + ExifIFD + GPS IFD + IFD1 thumbnail."""
    E = lambda tag, t: (tag,) + t
    ifd0 = [
        E(0x010E, ascii_(mk(fmt, "ImageDescription"))),
        E(0x010F, ascii_(mk(fmt, "Make"))),
        E(0x0110, ascii_(mk(fmt, "Model"))),
        (0x0112, 3, 1, struct.pack("<H", 6)),               # Orientation (kept on purpose)
        E(0x0131, ascii_(mk(fmt, "Software"))),
        E(0x0132, ascii_("2019:01:01 " + mk(fmt, "DateTime")[-8:])),
        E(0x013B, ascii_(mk(fmt, "Artist"))),
        E(0x8298, ascii_(mk(fmt, "Copyright"))),
        E(0x9C9B, utf16_(mk(fmt, "XPTitle"))),
        E(0x9C9C, utf16_(mk(fmt, "XPComment"))),
        E(0x9C9D, utf16_(mk(fmt, "XPAuthor"))),
        E(0x9C9E, utf16_(mk(fmt, "XPKeywords"))),
        E(0x9C9F, utf16_(mk(fmt, "XPSubject"))),
    ]
    MARKERS[fmt].remove(f"MK_{fmt}_DateTime")
    exif_ifd = [
        E(0x9003, ascii_("2019:01:01 12:00:00")),
        E(0x927C, (7, 40, mk(fmt, "MakerNote").encode().ljust(40, b"\0"))),
        E(0x9286, (7, 8 + 30, b"ASCII\0\0\0" + mk(fmt, "UserComment").encode().ljust(30, b"\0"))),
        E(0xA430, ascii_(mk(fmt, "CameraOwnerName"))),
        E(0xA431, ascii_(mk(fmt, "BodySerialNumber"))),
        E(0xA435, ascii_(mk(fmt, "LensSerialNumber"))),
        E(0xA434, ascii_(mk(fmt, "LensModel"))),
        E(0xA420, ascii_(mk(fmt, "ImageUniqueID"))),
    ]
    gps_ifd = [
        (0x0000, 1, 4, bytes([2, 3, 0, 0])),
        E(0x0001, (2, 2, b"N\0")),
        (0x0002, 5, 3, struct.pack("<IIIIII", 40, 1, 44, 1, 1234, 100)),
        E(0x0003, (2, 2, b"W\0")),
        (0x0004, 5, 3, struct.pack("<IIIIII", 73, 1, 59, 1, 5678, 100)),
        E(0x001B, (7, 8 + 30, b"ASCII\0\0\0" + mk(fmt, "GPSProcessingMethod").encode().ljust(30, b"\0"))),
        E(0x001D, ascii_("2019:01:01")),
    ]
    # Lay out: header(8) IFD0 -> pointers to Exif/GPS, then IFD1.
    # Two passes to compute offsets.
    def assemble(exif_off, gps_off, ifd1_off):
        i0 = ifd0 + [(0x8769, 4, 1, struct.pack("<I", exif_off)), (0x8825, 4, 1, struct.pack("<I", gps_off))]
        b0 = ifd(i0, 8, ifd1_off)
        return b0
    b0 = assemble(0, 0, 0)
    exif_off = 8 + len(b0)
    bexif = ifd(exif_ifd, exif_off)
    gps_off = exif_off + len(bexif)
    bgps = ifd(gps_ifd, gps_off)
    ifd1_off = gps_off + len(bgps)
    # IFD1: thumbnail
    def ifd1_bytes(thumb_off):
        return ifd([(0x0103, 3, 1, struct.pack("<H", 6)),
                    (0x0201, 4, 1, struct.pack("<I", thumb_off)),
                    (0x0202, 4, 1, struct.pack("<I", len(thumb_jpeg)))], ifd1_off)
    b1 = ifd1_bytes(0)
    thumb_off = ifd1_off + len(b1)
    b1 = ifd1_bytes(thumb_off)
    b0 = assemble(exif_off, gps_off, ifd1_off)
    return b"II*\0" + struct.pack("<I", 8) + b0 + bexif + bgps + b1 + thumb_jpeg

def xmp(fmt):
    return f"""<?xpacket begin="\ufeff" id="W5M0MpCehiHzreSzNTczkc9d"?>
<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">
<rdf:Description rdf:about="" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:xmp="http://ns.adobe.com/xap/1.0/"
 xmlns:photoshop="http://ns.adobe.com/photoshop/1.0/" xmlns:xmpMM="http://ns.adobe.com/xap/1.0/mm/">
<dc:creator><rdf:Seq><rdf:li>{mk(fmt, "XMP_creator")}</rdf:li></rdf:Seq></dc:creator>
<xmp:CreatorTool>{mk(fmt, "XMP_CreatorTool")}</xmp:CreatorTool>
<photoshop:City>{mk(fmt, "XMP_City")}</photoshop:City>
<xmpMM:DocumentID>{mk(fmt, "XMP_DocumentID")}</xmpMM:DocumentID>
</rdf:Description></rdf:RDF></x:xmpmeta>
<?xpacket end="w"?>""".encode()

def thumb(fmt):
    """A tiny JPEG thumbnail that itself carries a COM marker."""
    b = io.BytesIO()
    Image.new("RGB", (16, 12), (200, 30, 30)).save(b, "JPEG")
    j = b.getvalue()
    com = mk(fmt, "ThumbnailComment").encode()
    return j[:2] + b"\xff\xfe" + struct.pack(">H", len(com) + 2) + com + j[2:]

def icc(fmt):
    """Minimal ICC profile whose 'desc' and 'cprt' tags carry markers."""
    desc = mk(fmt, "ICC_desc").encode()
    cprt = mk(fmt, "ICC_cprt").encode()
    def tag_desc(s): return b"desc\0\0\0\0" + struct.pack(">I", len(s) + 1) + s + b"\0" + b"\0" * 12 + b"\0" * 67
    def tag_text(s): return b"text\0\0\0\0" + s + b"\0"
    tags = [(b"desc", tag_desc(desc)), (b"cprt", tag_text(cprt))]
    off = 128 + 4 + 12 * len(tags)
    table = struct.pack(">I", len(tags)); body = b""
    for sig, data in tags:
        data += b"\0" * (-len(data) % 4)
        table += sig + struct.pack(">II", off + len(body), len(data)); body += data
    size = off + len(body)
    hdr = struct.pack(">I", size) + b"none" + b"\x02\x10\0\0" + b"mntrRGB XYZ " + b"\0" * 12 + b"acsp" + b"\0" * (128 - 40)
    return hdr + table + body

def seg(marker, payload):
    return b"\xff" + bytes([marker]) + struct.pack(">H", len(payload) + 2) + payload

# ---------------------------------------------------------------- JPEG
def make_jpeg():
    fmt = "jpg"
    MARKERS[fmt] = []
    b = io.BytesIO(); Image.new("RGB", (64, 48), (20, 120, 200)).save(b, "JPEG", quality=90)
    base = b.getvalue()
    exif = build_exif(fmt, thumb(fmt))
    iptc_rec = lambda ds, s: b"\x1c\x02" + bytes([ds]) + struct.pack(">H", len(s)) + s
    iptc = iptc_rec(80, mk(fmt, "IPTC_Byline").encode()) + iptc_rec(90, mk(fmt, "IPTC_City").encode()) + iptc_rec(116, mk(fmt, "IPTC_Copyright").encode())
    irb = b"8BIM\x04\x04\0\0" + struct.pack(">I", len(iptc)) + iptc + (b"\0" if len(iptc) % 2 else b"")
    segs = (
        seg(0xE1, b"Exif\0\0" + exif)
        + seg(0xE1, b"http://ns.adobe.com/xap/1.0/\0" + xmp(fmt))
        + seg(0xE2, b"ICC_PROFILE\0\x01\x01" + icc(fmt))
        + seg(0xED, b"Photoshop 3.0\0" + irb)
        + seg(0xEB, b"JP" + mk(fmt, "APP11_JUMBF_C2PA").encode())   # C2PA / content credentials
        + seg(0xE4, mk(fmt, "APP4_Vendor").encode())
        + seg(0xEC, b"Ducky" + mk(fmt, "APP12_Ducky").encode())
        + seg(0xFE, mk(fmt, "COM").encode())
    )
    data = base[:2] + segs + base[2:]
    data += mk(fmt, "TrailingAfterEOI").encode()           # junk after end of image
    open(f"{OUT}/photo.jpg", "wb").write(data)

# ---------------------------------------------------------------- PNG
def chunk(t, d):
    return struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d) & 0xffffffff)

def make_png():
    fmt = "png"; MARKERS[fmt] = []
    b = io.BytesIO(); Image.new("RGB", (32, 32), (0, 200, 0)).save(b, "PNG"); base = b.getvalue()
    ihdr_end = 8 + 25
    extra = (
        chunk(b"tEXt", b"Author\0" + mk(fmt, "tEXt").encode())
        + chunk(b"zTXt", b"Comment\0\0" + zlib.compress(mk(fmt, "zTXt").encode()))
        + chunk(b"iTXt", b"Description\0\0\0en\0\0" + mk(fmt, "iTXt").encode())
        + chunk(b"iTXt", b"Title\0\x01\0en\0\0" + zlib.compress(mk(fmt, "iTXt_compressed").encode()))
        + chunk(b"iTXt", b"XML:com.adobe.xmp\0\0\0\0\0" + xmp(fmt))
        + chunk(b"eXIf", build_exif(fmt, thumb(fmt)))
        + chunk(b"iCCP", b"prof\0\0" + zlib.compress(icc(fmt)))
        + chunk(b"tIME", struct.pack(">HBBBBB", 2019, 1, 1, 12, 0, 0))
        + chunk(b"prVt", mk(fmt, "private_chunk").encode())       # unknown ancillary chunk
    )
    data = base[:ihdr_end] + extra + base[ihdr_end:]
    data += mk(fmt, "TrailingAfterIEND").encode()
    open(f"{OUT}/graphic.png", "wb").write(data)

# ---------------------------------------------------------------- WebP
def make_webp():
    fmt = "webp"; MARKERS[fmt] = []
    b = io.BytesIO(); Image.new("RGB", (32, 32), (90, 0, 90)).save(b, "WEBP", lossless=True); base = b.getvalue()
    vp8l = base[12:]
    w = h = 32
    def rc(t, d): return t + struct.pack("<I", len(d)) + d + (b"\0" if len(d) % 2 else b"")
    vp8x = rc(b"VP8X", bytes([0x20 | 0x08 | 0x04, 0, 0, 0]) + (w - 1).to_bytes(3, "little") + (h - 1).to_bytes(3, "little"))
    body = vp8x + rc(b"ICCP", icc(fmt)) + vp8l + rc(b"EXIF", build_exif(fmt, thumb(fmt))) + rc(b"XMP ", xmp(fmt))
    body += rc(b"PRIV", mk(fmt, "unknown_chunk").encode())
    data = b"RIFF" + struct.pack("<I", 4 + len(body)) + b"WEBP" + body
    open(f"{OUT}/pic.webp", "wb").write(data)

# ---------------------------------------------------------------- PDF
def make_pdf():
    fmt = "pdf"; MARKERS[fmt] = []
    from pypdf import PdfWriter
    from pypdf.generic import NameObject, TextStringObject, DictionaryObject, ArrayObject, NumberObject, StreamObject, FloatObject
    w = PdfWriter()
    page = w.add_blank_page(200, 200)
    w.add_metadata({"/Author": mk(fmt, "Info_Author"), "/Title": mk(fmt, "Info_Title"),
                    "/Subject": mk(fmt, "Info_Subject"), "/Keywords": mk(fmt, "Info_Keywords"),
                    "/Creator": mk(fmt, "Info_Creator"), "/Producer": mk(fmt, "Info_Producer"),
                    "/Company": mk(fmt, "Info_CustomCompany"), "/SourceModified": mk(fmt, "Info_Custom2")})
    xs = StreamObject(); xs.set_data(xmp(fmt))
    xs[NameObject("/Type")] = NameObject("/Metadata"); xs[NameObject("/Subtype")] = NameObject("/XML")
    w._root_object[NameObject("/Metadata")] = w._add_object(xs)
    ps = StreamObject(); ps.set_data(xmp(fmt).replace(b"MK_pdf_XMP", b"MK_pdf_PageXMP"))
    for f in ("creator", "CreatorTool", "City", "DocumentID"): MARKERS[fmt].append(f"MK_pdf_PageXMP_{f}")
    ps[NameObject("/Type")] = NameObject("/Metadata"); ps[NameObject("/Subtype")] = NameObject("/XML")
    page[NameObject("/Metadata")] = w._add_object(ps)
    # A sticky-note comment with its author (/T) — like Acrobat comments.
    annot = DictionaryObject({NameObject("/Type"): NameObject("/Annot"), NameObject("/Subtype"): NameObject("/Text"),
        NameObject("/Rect"): ArrayObject([NumberObject(10), NumberObject(10), NumberObject(30), NumberObject(30)]),
        NameObject("/T"): TextStringObject(mk(fmt, "Annot_Author")),
        NameObject("/Contents"): TextStringObject("note body")})
    page[NameObject("/Annots")] = ArrayObject([w._add_object(annot)])
    # PieceInfo: app-private data Illustrator/Photoshop leave behind.
    w._root_object[NameObject("/PieceInfo")] = DictionaryObject({NameObject("/Illustrator"): DictionaryObject(
        {NameObject("/Private"): TextStringObject(mk(fmt, "PieceInfo"))})})
    b = io.BytesIO(); w.write(b); first = b.getvalue()
    # Incremental update: a NEW Info dict replaces the old one, the way
    # "Save" in many apps works. The old Info object stays in the file.
    info_num = max(int(x.split()[0]) for x in __import__("re").findall(rb"\n(\d+ 0) obj", first)) + 1
    root_ref = __import__("re").search(rb"/Root (\d+ \d+ R)", first).group(1)
    startxref = int(first.rsplit(b"startxref", 1)[1].split()[0])
    newinfo = f"{info_num} 0 obj\n<< /Author ({mk(fmt, 'Updated_Author')}) >>\nendobj\n".encode()
    off = len(first)
    xref_off = off + len(newinfo)
    upd = newinfo + f"xref\n0 1\n0000000000 65535 f \n{info_num} 1\n{off:010d} 00000 n \ntrailer\n<< /Size {info_num+1} /Root {root_ref.decode()} /Info {info_num} 0 R /Prev {startxref} >>\nstartxref\n{xref_off}\n%%EOF\n".encode()
    open(f"{OUT}/doc.pdf", "wb").write(first + upd)

# ---------------------------------------------------------------- Office
def zip_write(path, files):
    with zipfile.ZipFile(path, "w", zipfile.ZIP_DEFLATED) as z:
        for name, data in files.items():
            z.writestr(name, data)

def office_props(fmt, app_name):
    core = f"""<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:dcmitype="http://purl.org/dc/dcmitype/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">
<dc:title>{mk(fmt,'core_title')}</dc:title><dc:subject>{mk(fmt,'core_subject')}</dc:subject><dc:creator>{mk(fmt,'core_creator')}</dc:creator>
<cp:keywords>{mk(fmt,'core_keywords')}</cp:keywords><dc:description>{mk(fmt,'core_description')}</dc:description>
<cp:lastModifiedBy>{mk(fmt,'core_lastModifiedBy')}</cp:lastModifiedBy><cp:revision>7</cp:revision>
<cp:category>{mk(fmt,'core_category')}</cp:category><cp:contentStatus>{mk(fmt,'core_contentStatus')}</cp:contentStatus>
<dcterms:created xsi:type="dcterms:W3CDTF">2019-01-01T12:00:00Z</dcterms:created><dcterms:modified xsi:type="dcterms:W3CDTF">2019-01-02T12:00:00Z</dcterms:modified>
</cp:coreProperties>"""
    app = f"""<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties" xmlns:vt="http://schemas.openxmlformats.org/officeDocument/2006/docPropsVTypes">
<Template>{mk(fmt,'app_Template')}.dotm</Template><TotalTime>93</TotalTime><Application>{app_name}</Application>
<Manager>{mk(fmt,'app_Manager')}</Manager><Company>{mk(fmt,'app_Company')}</Company><HyperlinkBase>{mk(fmt,'app_HyperlinkBase')}</HyperlinkBase>
</Properties>"""
    custom = f"""<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/custom-properties" xmlns:vt="http://schemas.openxmlformats.org/officeDocument/2006/docPropsVTypes">
<property fmtid="{{D5CDD505-2E9C-101B-9397-08002B2CF9AE}}" pid="2" name="ClientName"><vt:lpwstr>{mk(fmt,'custom_property')}</vt:lpwstr></property>
<property fmtid="{{D5CDD505-2E9C-101B-9397-08002B2CF9AE}}" pid="3" name="MSIP_Label_Owner"><vt:lpwstr>{mk(fmt,'custom_MSIP_owner')}</vt:lpwstr></property>
</Properties>"""
    b = io.BytesIO(); Image.new("RGB", (32, 24), (1, 2, 3)).save(b, "JPEG")
    j = b.getvalue(); com = mk(fmt, "thumbnail_COM").encode()
    thumbj = j[:2] + b"\xff\xfe" + struct.pack(">H", len(com) + 2) + com + j[2:]
    return core, app, custom, thumbj

ROOT_RELS = lambda main, mainrel: f"""<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="{main}"/>
<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>
<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/>
<Relationship Id="rId4" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/custom-properties" Target="docProps/custom.xml"/>
<Relationship Id="rId5" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/thumbnail" Target="docProps/thumbnail.jpeg"/>
</Relationships>"""

CT_COMMON = """<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="jpeg" ContentType="image/jpeg"/>
<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/><Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/><Override PartName="/docProps/custom.xml" ContentType="application/vnd.openxmlformats-officedocument.custom-properties+xml"/>"""

W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:w15="http://schemas.microsoft.com/office/word/2012/wordml" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"'

def make_docx():
    fmt = "docx"; MARKERS[fmt] = []
    core, app, custom, th = office_props(fmt, "Microsoft Office Word")
    doc = f"""<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document {W}><w:body>
<w:p w:rsidR="00A1B2C3" w:rsidRDefault="00A1B2C3"><w:r><w:t>Visible body text.</w:t></w:r></w:p>
<w:p><w:ins w:id="1" w:author="{mk(fmt,'ins_author')}" w:date="2019-01-01T00:00:00Z"><w:r><w:t>inserted</w:t></w:r></w:ins>
<w:del w:id="2" w:author="{mk(fmt,'del_author')}" w:date="2019-01-01T00:00:00Z"><w:r><w:delText>deleted</w:delText></w:r></w:del></w:p>
<w:p><w:pPr><w:pPrChange w:id="5" w:author="{mk(fmt,'pPrChange_author')}" w:date="2019-01-01T00:00:00Z"><w:pPr/></w:pPrChange></w:pPr>
<w:commentRangeStart w:id="0"/><w:r><w:t>commented</w:t></w:r><w:commentRangeEnd w:id="0"/><w:r><w:commentReference w:id="0"/></w:r></w:p>
<w:sectPr/></w:body></w:document>"""
    comments = f"""<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:comments {W}><w:comment w:id="0" w:author="{mk(fmt,'comment_author')}" w:initials="{mk(fmt,'comment_initials')}" w:date="2019-01-01T00:00:00Z"><w:p><w:r><w:t>comment text</w:t></w:r></w:p></w:comment></w:comments>"""
    people = f"""<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w15:people {W}><w15:person w15:author="{mk(fmt,'people_author')}"><w15:presenceInfo w15:providerId="AD" w15:userId="{mk(fmt,'people_userId')}"/></w15:person></w15:people>"""
    settings = f"""<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:settings {W}><w:attachedTemplate r:id="rIdT"/><w:rsids><w:rsidRoot w:val="00A1B2C3"/><w:rsid w:val="00A1B2C3"/></w:rsids></w:settings>"""
    settings_rels = f"""<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rIdT" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/attachedTemplate" Target="file:///C:/Users/{mk(fmt,'attachedTemplate_path')}/Normal.dotm" TargetMode="External"/></Relationships>"""
    doc_rels = """<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/comments" Target="comments.xml"/>
<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/settings" Target="settings.xml"/>
<Relationship Id="rId3" Type="http://schemas.microsoft.com/office/2011/relationships/people" Target="people.xml"/></Relationships>"""
    ct = f"""<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">{CT_COMMON}
<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
<Override PartName="/word/comments.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.comments+xml"/>
<Override PartName="/word/settings.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.settings+xml"/>
<Override PartName="/word/people.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.people+xml"/></Types>"""
    zip_write(f"{OUT}/report.docx", {"[Content_Types].xml": ct, "_rels/.rels": ROOT_RELS("word/document.xml", ""),
        "docProps/core.xml": core, "docProps/app.xml": app, "docProps/custom.xml": custom, "docProps/thumbnail.jpeg": th,
        "word/document.xml": doc, "word/comments.xml": comments, "word/people.xml": people,
        "word/settings.xml": settings, "word/_rels/settings.xml.rels": settings_rels, "word/_rels/document.xml.rels": doc_rels})

def make_xlsx():
    fmt = "xlsx"; MARKERS[fmt] = []
    core, app, custom, th = office_props(fmt, "Microsoft Excel")
    S = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006" xmlns:x15ac="http://schemas.microsoft.com/office/spreadsheetml/2010/11/ac"'
    wb = f"""<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook {S} mc:Ignorable="x15ac"><fileVersion appName="xl"/>
<mc:AlternateContent><mc:Choice Requires="x15"><x15ac:absPath url="C:\\Users\\{mk(fmt,'absPath')}\\Documents\\"/></mc:Choice></mc:AlternateContent>
<sheets><sheet name="Sheet1" sheetId="1" r:id="rId1"/></sheets></workbook>"""
    sheet = f"""<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet {S}><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>visible</t></is></c></row></sheetData></worksheet>"""
    comments = f"""<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<comments {S}><authors><author>{mk(fmt,'comment_author')}</author></authors><commentList><comment ref="A1" authorId="0"><text><t>note</t></text></comment></commentList></comments>"""
    persons = f"""<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<personList xmlns="http://schemas.microsoft.com/office/spreadsheetml/2018/threadedcomments"><person displayName="{mk(fmt,'person_displayName')}" id="{{11111111-1111-1111-1111-111111111111}}" userId="{mk(fmt,'person_userId')}" providerId="AD"/></personList>"""
    wb_rels = """<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
<Relationship Id="rId2" Type="http://schemas.microsoft.com/office/2017/10/relationships/person" Target="persons/person.xml"/></Relationships>"""
    sh_rels = """<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/comments" Target="../comments1.xml"/></Relationships>"""
    ct = f"""<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">{CT_COMMON}
<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
<Override PartName="/xl/comments1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.comments+xml"/>
<Override PartName="/xl/persons/person.xml" ContentType="application/vnd.ms-excel.person+xml"/></Types>"""
    zip_write(f"{OUT}/sheet.xlsx", {"[Content_Types].xml": ct, "_rels/.rels": ROOT_RELS("xl/workbook.xml", ""),
        "docProps/core.xml": core, "docProps/app.xml": app, "docProps/custom.xml": custom, "docProps/thumbnail.jpeg": th,
        "xl/workbook.xml": wb, "xl/_rels/workbook.xml.rels": wb_rels, "xl/worksheets/sheet1.xml": sheet,
        "xl/worksheets/_rels/sheet1.xml.rels": sh_rels, "xl/comments1.xml": comments, "xl/persons/person.xml": persons})

def make_pptx():
    fmt = "pptx"; MARKERS[fmt] = []
    from pptx import Presentation
    p = Presentation(); p.slides.add_slide(p.slide_layouts[6])
    b = io.BytesIO(); p.save(b)
    core, app, custom, th = office_props(fmt, "Microsoft Office PowerPoint")
    authors = f"""<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:cmAuthorLst xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"><p:cmAuthor id="1" name="{mk(fmt,'cmAuthor_name')}" initials="{mk(fmt,'cmAuthor_initials')}" lastIdx="1" clrIdx="0"/></p:cmAuthorLst>"""
    zin = zipfile.ZipFile(b)
    files = {n: zin.read(n) for n in zin.namelist()}
    files["docProps/core.xml"] = core; files["docProps/app.xml"] = app
    files["docProps/custom.xml"] = custom; files["ppt/commentAuthors.xml"] = authors
    files["_rels/.rels"] = ROOT_RELS("ppt/presentation.xml", "")
    files["docProps/thumbnail.jpeg"] = th
    ct = files["[Content_Types].xml"].decode()
    ct = ct.replace("</Types>", '<Override PartName="/docProps/custom.xml" ContentType="application/vnd.openxmlformats-officedocument.custom-properties+xml"/><Override PartName="/ppt/commentAuthors.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.commentAuthors+xml"/></Types>')
    if 'Extension="jpeg"' not in ct: ct = ct.replace("</Types>", '<Default Extension="jpeg" ContentType="image/jpeg"/></Types>')
    files["[Content_Types].xml"] = ct
    pr = files["ppt/_rels/presentation.xml.rels"].decode().replace("</Relationships>",
        '<Relationship Id="rId99" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/commentAuthors" Target="commentAuthors.xml"/></Relationships>')
    files["ppt/_rels/presentation.xml.rels"] = pr
    zip_write(f"{OUT}/deck.pptx", files)

# ---------------------------------------------------------------- MP4 / MOV / M4A / MP3
def ff(args):
    subprocess.run(["ffmpeg", "-y", "-loglevel", "error"] + args, check=True)

def make_av():
    fmt = "mp4"; MARKERS[fmt] = []
    meta = []
    for key in ("title", "artist", "comment", "album", "copyright", "description", "encoder"):
        meta += ["-metadata", f"{key}={mk(fmt, key)}"]
    meta += ["-metadata", f"location=+40.7128-074.0060/", "-metadata", f"com.apple.quicktime.location.ISO6709=+40.7128-074.0060/"]
    meta += ["-metadata", f"com.apple.quicktime.make={mk(fmt,'qt_make')}", "-metadata", f"com.apple.quicktime.model={mk(fmt,'qt_model')}",
             "-metadata", f"com.apple.quicktime.software={mk(fmt,'qt_software')}"]
    meta += ["-metadata:s:v:0", f"handler_name={mk(fmt,'handler_name')}", "-metadata:s:v:0", f"title={mk(fmt,'stream_title')}"]
    ff(["-f", "lavfi", "-i", "testsrc=size=160x120:rate=10:duration=1", "-f", "lavfi", "-i", "sine=duration=1",
        "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", "-movflags", "+use_metadata_tags",
        *meta, f"{OUT}/clip.mp4"])
    # MOV with QuickTime 'keys' style metadata (iPhone style)
    fmt = "mov"; MARKERS[fmt] = []
    ff(["-f", "lavfi", "-i", "testsrc=size=160x120:rate=10:duration=1", "-c:v", "libx264", "-pix_fmt", "yuv420p",
        "-movflags", "+use_metadata_tags",
        "-metadata", f"com.apple.quicktime.location.ISO6709=+51.5074-000.1278+011.000/",
        "-metadata", f"com.apple.quicktime.make={mk(fmt,'qt_make')}", "-metadata", f"com.apple.quicktime.model={mk(fmt,'qt_model')}",
        "-metadata", f"com.apple.quicktime.creationdate=2019-01-01T12:00:00+0000",
        "-metadata", f"title={mk(fmt,'title')}", f"{OUT}/iphone.mov"])
    fmt = "m4a"; MARKERS[fmt] = []
    ff(["-f", "lavfi", "-i", "sine=duration=1", "-c:a", "aac",
        "-metadata", f"artist={mk(fmt,'artist')}", "-metadata", f"title={mk(fmt,'title')}",
        "-metadata", f"comment={mk(fmt,'comment')}", f"{OUT}/voice.m4a"])
    fmt = "mp3"; MARKERS[fmt] = []
    ff(["-f", "lavfi", "-i", "sine=duration=1", "-c:a", "libmp3lame", "-id3v2_version", "3", "-write_id3v1", "1",
        "-metadata", f"artist={mk(fmt,'id3_artist')}", "-metadata", f"title={mk(fmt,'id3_title')}",
        "-metadata", f"comment={mk(fmt,'id3_comment')}", "-metadata", f"album={mk(fmt,'id3_album')}",
        "-metadata", f"TXXX=custom", "-metadata", f"encoded_by={mk(fmt,'id3_encoded_by')}", f"{OUT}/song.mp3"])
    # APEv2 tag at the end, like some taggers write.
    ape_item = lambda k, v: struct.pack("<II", len(v), 0) + k + b"\0" + v
    items = ape_item(b"Artist", mk("mp3", "APE_artist").encode())
    footer = b"APETAGEX" + struct.pack("<IIII", 2000, len(items) + 32, 1, 0) + b"\0" * 8
    with open(f"{OUT}/song.mp3", "ab") as f: f.write(items + footer)

def build(out):
    """Writes one file per format to `out`, plus markers.json."""
    global OUT
    OUT = str(out)
    os.makedirs(OUT, exist_ok=True)
    MARKERS.clear()
    for fn in (make_jpeg, make_png, make_webp, make_pdf, make_docx, make_xlsx, make_pptx, make_av):
        fn()
    json.dump(MARKERS, open(f"{OUT}/markers.json", "w"), indent=1)
    return MARKERS
