// Unit tests for folder reading and clutter skipping (content/folders.js)
// and file-name cleaning (content/fingerprint.js). Run: node --test tests/unit
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

function load(files) {
  const SU = {
    settings: { skipJunk: true, removeMetadata: true, meta: {} },
    paths: new Map(),
    pathOf: (f) => SU.paths.get(f) || f.name,
    addProcessor() {},
    reencoded: new WeakSet(),
    say() {},
    ui: { toast() {} },
  };
  const ctx = vm.createContext({ SU, window: { addEventListener() {} }, console: { warn() {} }, File, Blob, Date, crypto });
  for (const f of files) vm.runInContext(fs.readFileSync(path.join(__dirname, "../../content", f), "utf8"), ctx);
  return SU;
}

// Builds files with folder paths, as a folder pick gives them.
function folder(SU, tree) {
  return Object.entries(tree).map(([p, text]) => {
    const f = new File([text], p.split("/").pop());
    SU.paths.set(f, p);
    return f;
  });
}

test("drops system files and clutter folders inside folders", async () => {
  const SU = load(["folders.js"]);
  const files = folder(SU, {
    "proj/a.js": "", "proj/.DS_Store": "", "proj/Thumbs.db": "",
    "proj/node_modules/x/index.js": "", "proj/.git/HEAD": "", "proj/src/b.js": "",
  });
  const kept = await SU.prepareFiles(files, {});
  assert.deepEqual(kept.map((f) => SU.pathOf(f)).sort(), ["proj/a.js", "proj/src/b.js"]);
});

test("a system file picked by itself is kept", async () => {
  const SU = load(["folders.js"]);
  const f = new File([""], "Thumbs.db");
  assert.equal((await SU.prepareFiles([f], {})).length, 1);
});

test("honors .gitignore: patterns, negation, anchoring, folders, nesting", async () => {
  const SU = load(["folders.js"]);
  const files = folder(SU, {
    "proj/.gitignore": "*.log\n!keep.log\n/dist\nbuild/\n",
    "proj/app.log": "", "proj/keep.log": "", "proj/dist/out.js": "", "proj/src/dist/ok.js": "",
    "proj/build/x.js": "", "proj/src/main.js": "",
    "proj/sub/.gitignore": "secret.txt\n", "proj/sub/secret.txt": "", "proj/secret.txt": "",
  });
  const kept = (await SU.prepareFiles(files, {})).map((f) => SU.pathOf(f)).sort();
  assert.deepEqual(kept, [
    "proj/.gitignore", "proj/keep.log", "proj/secret.txt", "proj/src/dist/ok.js", "proj/src/main.js", "proj/sub/.gitignore",
  ]);
});

test("skipping can be turned off", async () => {
  const SU = load(["folders.js"]);
  SU.settings.skipJunk = false;
  const files = folder(SU, { "proj/.gitignore": "*.log\n", "proj/a.log": "", "proj/node_modules/x.js": "" });
  assert.equal((await SU.prepareFiles(files, {})).length, 3);
});

test("unreadable files and folders are counted, the rest still come back", async () => {
  const SU = load(["folders.js"]);
  const file = (name, p, fail) => ({ isFile: true, name, fullPath: p, file: (ok, err) => (fail ? err(new Error("NotReadable")) : ok(new File([""], name))) });
  const dir = (name, p, children, fail) => ({
    isDirectory: true, name, fullPath: p,
    createReader: () => { let done = false; return { readEntries: (ok, err) => (fail ? err(new Error("x")) : done ? ok([]) : ((done = true), ok(children))) }; },
  });
  const tree = dir("proj", "/proj", [
    file("a.txt", "/proj/a.txt"), file("bad.txt", "/proj/bad.txt", true), dir("broken", "/proj/broken", [], true),
    dir("node_modules", "/proj/node_modules", [file("x.js", "/proj/node_modules/x.js")]),
    dir("src", "/proj/src", [file("b.txt", "/proj/src/b.txt")]),
  ]);
  const stats = {};
  const files = await SU.readEntries([tree], stats);
  assert.deepEqual([...files].map((f) => SU.pathOf(f)).sort(), ["proj/a.txt", "proj/src/b.txt"]);
  assert.equal(stats.failed, 2);
  assert.equal(stats.skipped, 1);
});

test("file names lose dates, times and camera prefixes", () => {
  const SU = load(["fingerprint.js"]);
  const cases = {
    "PXL_20240501_183012345.jpg": "photo.jpg",
    "PXL_20240501_183012345.MP.jpg": "photo.jpg",
    "IMG-20240501-WA0012.jpeg": "photo.jpeg",
    "Screenshot 2024-05-01 at 12.30.45 PM.png": "photo.png",
    "DSC_0042.JPG": "photo.JPG",
    "VID_20230101_101010.mp4": "video.mp4",
    "Invoice 2024-03-15.pdf": "Invoice.pdf",
    "family dinner 20231224_190000.jpg": "family dinner.jpg",
    "holiday.jpg": "holiday.jpg",
    "report.docx": "report.docx",
  };
  for (const [from, to] of Object.entries(cases)) assert.equal(SU.plainName(from, ""), to, from);
});
