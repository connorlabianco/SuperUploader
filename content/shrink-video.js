// Shrinks videos that are over a site's size limit, after asking. Off by
// default ("Shrink videos" in settings), because it can take a while.
//
// Uses mediabunny with Chrome's built-in video encoder (WebCodecs): it
// works out the bitrate that fits the limit from the video's length,
// lowers the resolution when that bitrate is low, and re-encodes. H.264
// in MP4 is preferred, since every site and player takes it; VP9 or WebM
// are used where H.264 isn't available. The original metadata (location,
// device, dates) isn't carried over.

(function () {
  const VIDEO = /^video\//;
  const AUDIO_BPS = 96000;

  // A resolution that suits the bitrate, so low bitrates don't look blocky.
  function widthFor(bps, width) {
    if (bps < 350e3) return Math.min(width, 640);
    if (bps < 800e3) return Math.min(width, 854);
    if (bps < 1.8e6) return Math.min(width, 1280);
    return Math.min(width, 1920);
  }

  async function encode(file, limit, ctx, scaleBitrate) {
    const M = self.Mediabunny;
    const input = new M.Input({ source: new M.BlobSource(file), formats: M.ALL_FORMATS });
    const duration = await input.computeDuration();
    const track = await input.getPrimaryVideoTrack();
    if (!duration || !track) throw new Error("no video track");

    // Container: MP4 unless the site only takes WebM.
    const mp4Ok = !ctx.input || SU.accepts(ctx.accept, "x.mp4", "video/mp4");
    const webmOk = !ctx.input || SU.accepts(ctx.accept, "x.webm", "video/webm");
    const useMp4 = mp4Ok || !webmOk;
    const videoCodec = await M.getFirstEncodableVideoCodec(useMp4 ? ["avc", "vp9", "av1"] : ["vp9", "vp8", "av1"]);
    const audioCodec = await M.getFirstEncodableAudioCodec(useMp4 ? ["aac", "opus"] : ["opus", "vorbis"]);
    if (!videoCodec) throw new Error("this browser can't encode video");

    const budget = limit * 0.92 * 8 * scaleBitrate; // bits, leaving room for the container
    const videoBps = Math.max(120e3, budget / duration - AUDIO_BPS);
    const width = widthFor(videoBps, track.displayWidth);

    const output = new M.Output({
      format: useMp4 ? new M.Mp4OutputFormat() : new M.WebMOutputFormat(),
      target: new M.BufferTarget(),
    });
    const conversion = await M.Conversion.init({
      input,
      output,
      video: { codec: videoCodec, bitrate: Math.round(videoBps), width: width - (width % 2) },
      audio: audioCodec ? { codec: audioCodec, bitrate: AUDIO_BPS } : { discard: true },
    });
    if (!conversion.isValid) throw new Error("this video can't be converted here");

    if (SU.progress) SU.progress.preparing(0, 100, ctx);
    conversion.onProgress = (p) => {
      if (ctx.cancelled) conversion.cancel();
      else if (SU.progress) SU.progress.video(Math.round(p * 100), file.name, ctx);
    };
    await conversion.execute();
    if (SU.progress) SU.progress.stop();
    if (ctx.cancelled) throw SU.CANCELLED;
    return {
      blob: new Blob([output.target.buffer], { type: useMp4 ? "video/mp4" : "video/webm" }),
      ext: useMp4 ? ".mp4" : ".webm",
    };
  }

  // Called by shrink.js for files that aren't photos.
  SU.shrinkOther = async function (file, limit, ctx) {
    if (!VIDEO.test(file.type) || !SU.settings.shrinkVideo) {
      SU.say(`${file.name} is ${SU.formatSize(file.size)}, over this site's ${SU.formatSize(limit)} limit.`);
      return file;
    }
    if (SU.settings.shrinkMode === "ask") {
      const yes = await SU.askEach(
        ctx,
        "shrinkVideo",
        `${file.name} is ${SU.formatSize(file.size)}. The limit is ${SU.formatSize(limit)}. Shrink the video? This can take a few minutes.`
      );
      if (!yes) return null;
    }
    try {
      await SU.loadLib("mediabunny");
      let out = await encode(file, limit, ctx, 1);
      // Bitrates are targets, not promises: if it came out a little big,
      // try once more, aiming lower by as much as it overshot.
      if (out.blob.size > limit) out = await encode(file, limit, ctx, (limit / out.blob.size) * 0.9);
      if (out.blob.size > limit || out.blob.size >= file.size) {
        SU.say(`Couldn't shrink ${file.name} enough, so it wasn't uploaded.`);
        return null;
      }
      const name = file.name.replace(/\.[^.]+$/, "") + out.ext;
      return new File([out.blob], name, { type: out.blob.type, lastModified: Date.now() });
    } catch (err) {
      if (err === SU.CANCELLED || (err && err.name === "ConversionCanceledError")) throw SU.CANCELLED;
      console.warn("[SuperUploader]", err);
      if (SU.progress) SU.progress.stop();
      SU.say(`Couldn't shrink ${file.name} (${err.message}), so it wasn't uploaded.`);
      return null;
    }
  };
})();
