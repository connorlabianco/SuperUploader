// What happens when hidden info can't be removed from a file, following
// the "If metadata can't be removed" setting:
//   block  - don't upload it, and say why (default)
//   ask    - let the user decide
//   upload - upload it unchanged

(function () {
  SU.metaFailed = async function (file, reason, ctx) {
    const policy = SU.settings.metaFailure;

    if (policy === "upload") {
      SU.say(`Couldn't remove hidden info from ${file.name} because ${reason}. It was uploaded unchanged.`);
      return file;
    }

    if (policy === "ask" && SU.ui) {
      const choice = await SU.ui.ask(
        `Couldn't remove hidden info from ${file.name} because ${reason}.`,
        [
          { key: "upload", label: "Upload anyway" },
          { key: "skip", label: "Don't upload" },
        ]
      );
      return choice === "upload" ? file : null;
    }

    SU.say(`Couldn't remove hidden info from ${file.name} because ${reason}. It was not uploaded.`);
    return null;
  };
})();
