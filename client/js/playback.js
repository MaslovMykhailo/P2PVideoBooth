// playback.js — MediaSource Extensions sink. Receives the echoed recording from
// the server (media-begin{mime} → binary chunks → media-end) and appends the
// bytes to a SourceBuffer for playback in the Playback <video>.

export class Playback {
  /**
   * @param {HTMLVideoElement} videoEl
   * @param {(text: string) => void} [onStatus]
   */
  constructor(videoEl, onStatus) {
    this.videoEl = videoEl;
    this.onStatus = onStatus || (() => {});
    this.mediaSource = null;
    this.sourceBuffer = null;
    this.queue = []; // ArrayBuffers waiting for the SourceBuffer to be idle
    this.ended = false; // media-end seen; call endOfStream once queue drains
  }

  // media-begin: (re)initialise the MediaSource for a fresh recording.
  begin(mime) {
    if (!("MediaSource" in window) || !MediaSource.isTypeSupported(mime)) {
      this.onStatus(`MSE cannot play ${mime}`);
      return;
    }

    this.queue = [];
    this.ended = false;
    this.sourceBuffer = null;
    this.mediaSource = new MediaSource();
    this.videoEl.src = URL.createObjectURL(this.mediaSource);

    this.mediaSource.addEventListener(
      "sourceopen",
      () => {
        URL.revokeObjectURL(this.videoEl.src);
        this.sourceBuffer = this.mediaSource.addSourceBuffer(mime);
        this.sourceBuffer.addEventListener("updateend", () => this._pump());
        this._pump();
      },
      { once: true }
    );

    this.onStatus("Receiving recording…");
  }

  // A binary chunk echoed back from the server.
  append(arrayBuffer) {
    this.queue.push(arrayBuffer);
    this._pump();
  }

  // media-end: no more chunks will arrive.
  end() {
    this.ended = true;
    this._pump();
  }

  // Drain the queue into the SourceBuffer one append at a time, then finalise.
  _pump() {
    const sb = this.sourceBuffer;
    if (!sb || sb.updating) return;

    if (this.queue.length > 0) {
      sb.appendBuffer(this.queue.shift());
      return;
    }

    if (this.ended && this.mediaSource.readyState === "open") {
      try {
        this.mediaSource.endOfStream();
      } catch {
        /* already ended */
      }
      this.onStatus("Playback ready.");
      this.videoEl.play().catch(() => {});
    }
  }
}
