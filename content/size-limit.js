// Works out a site's file size limit from the page around an upload box,
// for example "Max file size: 5 MB" or a data-max-size attribute.

(function () {
  const UNITS = { k: 1e3, kb: 1e3, m: 1e6, mb: 1e6, g: 1e9, gb: 1e9 };
  const TEXT = new RegExp(
    "(?:max(?:imum)?(?:\\s+file)?(?:\\s+size)?|up\\s+to|limit|no\\s+(?:larger|bigger)\\s+than|less\\s+than|smaller\\s+than|under)" +
      "[^0-9]{0,25}(\\d+(?:[.,]\\d+)?)\\s*(kb|mb|gb|k|m|g)\\b" +
      "|(\\d+(?:[.,]\\d+)?)\\s*(kb|mb|gb)\\s*(?:max(?:imum)?|limit)",
    "i"
  );
  const ATTRS = ["data-max-size", "data-maxsize", "data-max-file-size", "data-max-filesize", "data-size-limit"];

  function fromText(text) {
    const m = text.match(TEXT);
    if (!m) return null;
    const num = parseFloat((m[1] || m[3]).replace(",", "."));
    const unit = (m[2] || m[4]).toLowerCase();
    return Math.round(num * UNITS[unit]);
  }

  // A limit on all files together, like "25 MB total" or "combined size
  // up to 10 MB". Returns bytes, or null.
  const TOTAL = new RegExp(
    "(?:total|combined|in\\s+all|altogether)[^0-9.]{0,30}(\\d+(?:[.,]\\d+)?)\\s*(kb|mb|gb)\\b" +
      "|(\\d+(?:[.,]\\d+)?)\\s*(kb|mb|gb)\\s*(?:in\\s+)?(?:total|combined|altogether)",
    "i"
  );
  SU.findTotalLimit = function (el) {
    for (let n = el, level = 0; n && level < 5; level++, n = n.parentElement) {
      if (level === 0 && SU.isFileInput(n)) continue;
      const m = (n.innerText || "").slice(0, 3000).match(TOTAL);
      if (m) return Math.round(parseFloat((m[1] || m[3]).replace(",", ".")) * UNITS[(m[2] || m[4]).toLowerCase()]);
    }
    return null;
  };

  // Returns the limit in bytes, or null if none was found.
  // Sizes use 1 MB = 1,000,000 bytes, the smaller reading, to stay safe.
  SU.findSizeLimit = function (input) {
    let el = input;
    for (let level = 0; el && level < 5; level++, el = el.parentElement) {
      for (const a of ATTRS) {
        const v = el.getAttribute && el.getAttribute(a);
        if (v && /^\d+(\.\d+)?$/.test(v)) {
          const n = parseFloat(v);
          return n > 10000 ? n : Math.round(n * 1e6); // bytes, or MB if small
        }
      }
      if (level > 0) {
        const text = (el.innerText || "").slice(0, 3000);
        const limit = fromText(text);
        if (limit) return limit;
      }
    }
    return null;
  };
})();
