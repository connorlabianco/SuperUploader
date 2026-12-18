// Loads the bigger libraries (zip, PDF) only when a feature needs them,
// so pages don't pay for them on every visit. The background script
// injects them into this page's content script world.

(function () {
  const loading = {};

  SU.loadLib = function (name) {
    if (!loading[name]) {
      loading[name] = chrome.runtime
        .sendMessage({ type: "su-load-lib", name })
        .then((res) => {
          if (!res || !res.ok) throw new Error(res ? res.error : "no response");
        })
        .catch((err) => {
          delete loading[name];
          throw err;
        });
    }
    return loading[name];
  };
})();
