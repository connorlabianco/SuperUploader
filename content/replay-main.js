// Runs in the page's own JavaScript world, not the extension's.
// When SuperUploader replays a drop with prepared files, Chrome gives those
// files no file handle, so sites that read drops with
// getAsFileSystemHandle() would get nothing. Only when Chrome's own answer
// is empty for a file, this hands back a simple handle to that same file.
// Real drops, which have real handles, are not changed.

(function () {
  const proto = window.DataTransferItem && DataTransferItem.prototype;
  if (!proto) return;

  if (typeof proto.getAsFileSystemHandle === "function") {
    const original = proto.getAsFileSystemHandle;
    proto.getAsFileSystemHandle = function () {
      // Read the file now: a drop's items are only readable during the event.
      const file = this.kind === "file" ? this.getAsFile() : null;
      return Promise.resolve(original.apply(this, arguments)).then((handle) => {
        if (handle || !file) return handle;
        const standIn = {
          kind: "file",
          name: file.name,
          getFile: async () => file,
          isSameEntry: async (other) => other === standIn,
        };
        return standIn;
      });
    };
  }

  // The same for file entries. Sites such as jQuery File Upload and Fine
  // Uploader read webkitGetAsEntry() first; with no entry they get no files
  // and the drop silently does nothing.
  const originalEntry = proto.webkitGetAsEntry;
  if (typeof originalEntry === "function") {
    proto.webkitGetAsEntry = function () {
      const entry = originalEntry.apply(this, arguments);
      // Read the file now: a drop's items are only readable during the event.
      const file = this.kind === "file" ? this.getAsFile() : null;
      if (entry || !file) return entry;
      return {
        isFile: true,
        isDirectory: false,
        name: file.name,
        fullPath: "/" + file.name,
        file: (ok) => ok(file),
      };
    };
  }

  // Chrome reports effectAllowed as "none" for a drop made by script, and
  // Fine Uploader ignores a drop that says so. Report "all" for the drops
  // SuperUploader replays; real drops are not changed.
  const replayed = new WeakSet();
  window.addEventListener(
    "drop",
    (e) => {
      if (!e.isTrusted && e.dataTransfer) replayed.add(e.dataTransfer);
    },
    true
  );
  const effect = Object.getOwnPropertyDescriptor(DataTransfer.prototype, "effectAllowed");
  if (effect && effect.get) {
    Object.defineProperty(DataTransfer.prototype, "effectAllowed", {
      configurable: true,
      get() {
        return replayed.has(this) ? "all" : effect.get.call(this);
      },
      set(value) {
        effect.set.call(this, value);
      },
    });
  }
})();
