// recorder.js — records a MediaStream with MediaRecorder, buffers the chunks,
// then on stop sends them to the server: media-begin{mime} → binary chunks → media-end.
// The server echoes them back to us, where playback.js feeds them into MSE.

// Pick the first supported webm flavour. webm is a streaming container, so its
// chunks can be appended to a single MSE SourceBuffer in order.
const MIME_CANDIDATES = [
  'video/webm;codecs="vp8,opus"',
  'video/webm;codecs=vp8,opus',
  "video/webm;codecs=vp8",
  "video/webm",
];

function pickMime() {
  for (const mime of MIME_CANDIDATES) {
    if (window.MediaRecorder && MediaRecorder.isTypeSupported(mime)) {
      return mime;
    }
  }
  return "";
}

export class Recorder {
  /** @param {import('./signaling.js').Signaling} signaling */
  constructor(signaling) {
    this.signaling = signaling;
    this.mediaRecorder = null;
    this.chunks = [];
    this.mime = "";
  }

  get recording() {
    return this.mediaRecorder && this.mediaRecorder.state === "recording";
  }

  start(stream) {
    const mime = pickMime();
    if (!mime) throw new Error("No supported webm MIME type for MediaRecorder");
    this.mime = mime;
    this.chunks = [];

    this.mediaRecorder = new MediaRecorder(stream, { mimeType: mime });
    this.mediaRecorder.addEventListener("dataavailable", (ev) => {
      if (ev.data && ev.data.size > 0) this.chunks.push(ev.data);
    });
    this.mediaRecorder.addEventListener("stop", () => this._flush());
    // Emit a chunk roughly every 250ms so we accumulate multiple clusters.
    this.mediaRecorder.start(250);
  }

  stop() {
    if (this.recording) this.mediaRecorder.stop();
  }

  // Send the recorded session to the server for the round-trip.
  async _flush() {
    this.signaling.sendJSON({ type: "media-begin", mime: this.mime });
    for (const blob of this.chunks) {
      const buf = await blob.arrayBuffer();
      this.signaling.sendBinary(buf);
    }
    this.signaling.sendJSON({ type: "media-end" });
    this.chunks = [];
  }
}
