"""Generates the fixtures that aren't committed, into tests/.work/fixtures:
- forensic/: one file per cleaned format, with a unique marker planted in
  every metadata field (see forensic_fixtures.py)
- large photo, transparent PNG and video for the shrinking benchmarks
- realistic PDFs (forms, bookmarks, links, several pages) and a few extra
  formats for the unique-upload test
Needs ffmpeg, Pillow, pypdf, python-docx, python-pptx and reportlab.
Run: python tests/make_fixtures.py"""
import io, os, sys, zipfile
from pathlib import Path
import numpy as np
from PIL import Image

sys.path.insert(0, os.path.dirname(__file__))
import forensic_fixtures
from harness import WORK, tool

OUT = WORK / "fixtures"


def photo_like(w, h, seed):
    """Smooth shapes plus fine grain, so it compresses like a real photo."""
    rng = np.random.default_rng(seed)
    y, x = np.mgrid[0:h, 0:w].astype(np.float32)
    img = np.zeros((h, w, 3), np.float32)
    for c in range(3):
        for _ in range(6):
            fx, fy, ph = rng.uniform(0.5, 6, 2).tolist() + [rng.uniform(0, 6.3)]
            img[..., c] += np.sin(x / w * fx * 6.3 + ph) * np.cos(y / h * fy * 6.3 + ph)
    img = (img - img.min()) / (img.max() - img.min()) * 200 + 20
    img += rng.normal(0, 9, img.shape)  # sensor-like grain
    return np.clip(img, 0, 255).astype(np.uint8)


def main():
    OUT.mkdir(parents=True, exist_ok=True)

    markers = forensic_fixtures.build(OUT / "forensic")
    print("forensic fixtures:", sum(len(set(v)) for v in markers.values()), "markers in", len(markers), "formats")

    # Shrinking inputs: a 12-megapixel photo, a transparent image, a video.
    Image.fromarray(photo_like(4000, 3000, 1)).save(OUT / "big.jpg", quality=92)
    rgba = np.dstack([photo_like(1800, 1800, 2), np.full((1800, 1800), 255, np.uint8)])
    rgba[600:1200, 600:1200, 3] = 0
    Image.fromarray(rgba, "RGBA").save(OUT / "alpha.png")
    tool("ffmpeg", "-y", "-loglevel", "error", "-f", "lavfi", "-i", "testsrc2=size=1280x720:rate=30:duration=10",
         "-f", "lavfi", "-i", "sine=frequency=440:duration=10", "-c:v", "libvpx-vp9", "-b:v", "3M",
         "-c:a", "libopus", "-shortest", str(OUT / "big.webm"), check=True)

    # A 10-second 720p H.264 phone-style video with location and device tags.
    tool("ffmpeg", "-y", "-loglevel", "error", "-i", str(OUT / "big.webm"), "-c:v", "libx264", "-preset", "veryfast", "-b:v", "4M",
         "-c:a", "aac", "-movflags", "+use_metadata_tags", "-metadata", "com.apple.quicktime.location.ISO6709=+40.7128-074.0060/",
         "-metadata", "com.apple.quicktime.make=Phone", "-metadata", "com.apple.quicktime.model=Model", str(OUT / "video720.mp4"), check=True)

    # Realistic PDF: several pages, form fields, bookmarks, a link.
    from reportlab.pdfgen import canvas
    c = canvas.Canvas(str(OUT / "form.pdf"))
    c.setAuthor("Test Author"); c.setTitle("Test plan")
    for n in range(3):
        c.drawString(72, 720, f"Page {n + 1} heading"); c.bookmarkPage(f"p{n}"); c.addOutlineEntry(f"Page {n + 1}", f"p{n}")
        if n == 0:
            c.acroForm.textfield(name="fullname", x=72, y=600, width=200, height=20, value="prefilled")
            c.acroForm.checkbox(name="agree", x=72, y=560, checked=True)
            c.linkURL("https://example.com", (72, 500, 200, 520)); c.drawString(72, 505, "example.com")
        c.showPage()
    c.save()

    # Extra formats for the unique-upload test.
    Image.new("RGBA", (40, 30), (10, 200, 90, 128)).save(OUT / "lossless.webp", "WEBP", lossless=True)
    Image.new("RGB", (41, 29), (200, 50, 50)).save(OUT / "lossy.webp", "WEBP", quality=80)
    frames = [Image.new("P", (20, 20), i * 40) for i in range(3)]
    frames[0].save(OUT / "anim.gif", save_all=True, append_images=frames[1:], duration=100, loop=0)
    with zipfile.ZipFile(OUT / "bundle.zip", "w") as z:
        z.writestr("a.txt", "hello"); z.writestr("b/c.txt", "world")
    # Fingerprint test: a Word file whose comment thread links paragraphs by
    # ID, with revision IDs, a document ID and variables; an MP4 with a
    # content-credentials (C2PA) box; a photo named the way phones name them.
    W14 = 'xmlns:w14="http://schemas.microsoft.com/office/word/2010/wordml" xmlns:w15="http://schemas.microsoft.com/office/word/2012/wordml"'
    W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" ' + W14
    z = zipfile.ZipFile(OUT / "forensic" / "report.docx"); parts = {n: z.read(n) for n in z.namelist()}
    parts["word/comments.xml"] = f'''<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:comments {W}>
<w:comment w:id="0" w:author="A1"><w:p w14:paraId="5A3C9E11" w14:textId="77777777"><w:r><w:t>first</w:t></w:r></w:p></w:comment>
<w:comment w:id="1" w:author="A2"><w:p w14:paraId="1B2C3D4E" w14:textId="77777777"><w:r><w:t>reply</w:t></w:r></w:p></w:comment></w:comments>'''.encode()
    parts["word/commentsExtended.xml"] = f'''<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w15:commentsEx {W}><w15:commentEx w15:paraId="5A3C9E11" w15:done="0"/><w15:commentEx w15:paraId="1B2C3D4E" w15:paraIdParent="5A3C9E11" w15:done="0"/></w15:commentsEx>'''.encode()
    add_w14 = lambda xml, root: xml if "xmlns:w14=" in xml.split(">", 2)[1] else xml.replace(f"<{root} ", f'<{root} xmlns:w14="http://schemas.microsoft.com/office/word/2010/wordml" ', 1)
    parts["word/settings.xml"] = add_w14(parts["word/settings.xml"].decode(), "w:settings").replace(
        "</w:settings>", '<w:docVars><w:docVar w:name="DMS_ID" w:val="FP_docVar"/></w:docVars><w15:docId w15:val="{FP-DOCID}"/></w:settings>').encode()
    parts["word/document.xml"] = add_w14(parts["word/document.xml"].decode(), "w:document").replace(
        '<w:p w:rsidR="00A1B2C3"', '<w:p w14:paraId="0ABCDEF1" w14:textId="0ABCDEF2" w:rsidR="00A1B2C3" w:rsidRPr="00FFEE11"').encode()
    parts["word/_rels/document.xml.rels"] = parts["word/_rels/document.xml.rels"].replace(b"</Relationships>",
        b'<Relationship Id="rId9" Type="http://schemas.microsoft.com/office/2011/relationships/commentsExtended" Target="commentsExtended.xml"/></Relationships>')
    parts["[Content_Types].xml"] = parts["[Content_Types].xml"].replace(b"</Types>",
        b'<Override PartName="/word/commentsExtended.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.commentsExtended+xml"/></Types>')
    with zipfile.ZipFile(OUT / "thread.docx", "w", zipfile.ZIP_DEFLATED) as o:
        for n, v in parts.items():
            o.writestr(n, v)
    c2pa = bytes.fromhex("d8fec3d61b0e483c92975828877ec481") + b"FP_c2pa_manifest" * 4
    (OUT / "c2pa.mp4").write_bytes((OUT / "forensic" / "clip.mp4").read_bytes() + (8 + len(c2pa)).to_bytes(4, "big") + b"uuid" + c2pa)
    (OUT / "PXL_20240501_183012345.jpg").write_bytes((OUT / "forensic" / "photo.jpg").read_bytes())
    old = 1546344000  # 2019-01-01
    for f in OUT.iterdir():
        if f.is_file():
            os.utime(f, (old, old))

    print("fixtures written to", OUT.relative_to(WORK.parent.parent))


if __name__ == "__main__":
    main()
