"""Tries hard to recover planted markers from a file.
Looks at: raw bytes (ASCII, UTF-16LE/BE), every zlib/deflate stream found
anywhere in the file, every member of a zip (recursively), PDFs fully
decompressed by qpdf (all objects, even unreferenced ones), and what
ffprobe reports. Usage: recover.py FILE MARKER... -> prints found markers."""
import io, json, re, subprocess, sys, tempfile, zipfile, zlib

def views(data, depth=0):
    """Yields every byte-view of the data we can derive."""
    yield data
    if depth > 3:
        return
    # zlib streams start with 0x78 0x01/5E/9C/DA; also try raw deflate after zip local headers
    for m in re.finditer(rb"\x78[\x01\x5e\x9c\xda]", data):
        try:
            d = zlib.decompressobj().decompress(data[m.start():], 1 << 24)
            if len(d) > 4:
                yield from views(d, depth + 1)
        except Exception:
            pass
    if data[:2] == b"PK" or b"PK\x03\x04" in data[:64]:
        try:
            z = zipfile.ZipFile(io.BytesIO(data))
            for n in z.namelist():
                yield n.encode()
                yield z.getinfo(n).comment
                yield from views(z.read(n), depth + 1)
            yield z.comment
        except Exception:
            pass
        # Also raw-inflate every local file entry (catches entries the
        # central directory no longer lists).
        for m in re.finditer(rb"PK\x03\x04", data):
            h = data[m.start():m.start() + 30]
            if len(h) < 30: continue
            nlen, xlen = int.from_bytes(h[26:28], "little"), int.from_bytes(h[28:30], "little")
            start = m.start() + 30 + nlen + xlen
            try:
                yield zlib.decompressobj(-15).decompress(data[start:], 1 << 24)
            except Exception:
                pass

def tool_views(path, data):
    if data[:4] == b"%PDF":
        with tempfile.NamedTemporaryFile(suffix=".pdf") as t:
            # --qdf + no object streams + decode everything; qpdf keeps
            # objects it can find by scanning, so orphans show up too.
            r = subprocess.run(["qpdf", "--qdf", "--object-streams=disable", "--decode-level=all",
                                "--preserve-unreferenced", path, t.name], capture_output=True)
            try: yield open(t.name, "rb").read()
            except Exception: pass
        # Older revisions: everything before each %%EOF is a complete earlier PDF.
        for m in re.finditer(rb"%%EOF", data):
            yield data[:m.end()]
    p = subprocess.run(["ffprobe", "-v", "error", "-show_format", "-show_streams", "-show_chapters", path], capture_output=True)
    yield p.stdout

def found(path, markers):
    data = open(path, "rb").read()
    blobs = list(views(data)) + list(tool_views(path, data))
    hits = set()
    for b in blobs:
        if not b: continue
        for m in markers:
            if m in hits: continue
            mb = m.encode()
            if mb in b or m.encode("utf-16-le") in b or m.encode("utf-16-be") in b:
                hits.add(m)
    return hits

if __name__ == "__main__":
    path, markers = sys.argv[1], sys.argv[2:]
    print(json.dumps(sorted(found(path, markers))))
