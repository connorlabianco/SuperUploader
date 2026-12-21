"""Builds the zip to upload to the Chrome Web Store: everything the
extension needs, nothing it doesn't (tests, reports, scripts, git files).
Run: python scripts/package.py  ->  dist/SuperUploader-<version>.zip"""
import json, zipfile
from pathlib import Path

REPO = Path(__file__).resolve().parents[1]
LEAVE_OUT = {"tests", "reports", "scripts", "docs", "dist", ".git", ".github", "node_modules", "__pycache__"}
LEAVE_OUT_FILES = {".gitignore", ".gitattributes", "requirements-dev.txt"}


def shipped():
    for path in sorted(REPO.rglob("*")):
        rel = path.relative_to(REPO)
        if path.is_file() and rel.parts[0] not in LEAVE_OUT and rel.name not in LEAVE_OUT_FILES and "__pycache__" not in rel.parts:
            yield path, rel


def main():
    version = json.loads((REPO / "manifest.json").read_text())["version"]
    out = REPO / "dist" / f"SuperUploader-{version}.zip"
    out.parent.mkdir(exist_ok=True)
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
        for path, rel in shipped():
            z.write(path, rel.as_posix())
    print(f"{out.relative_to(REPO)}: {out.stat().st_size / 1e6:.2f} MB")


if __name__ == "__main__":
    main()
