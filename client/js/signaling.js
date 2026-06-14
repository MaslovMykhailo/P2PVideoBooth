// signaling.js — thin WebSocket wrapper for the signaling channel.
// Text frames carry JSON control messages; binary frames carry recorded media
// bytes that the server echoes straight back for MSE playback.

export class Signaling {
  /**
   * @param {string} room  room id to join
   * @param {(msg: object) => void} onJSON     called with parsed text messages
   * @param {(buf: ArrayBuffer) => void} onBinary  called with binary frames
   */
  constructor(room, onJSON, onBinary) {
    this.room = room;
    this.onJSON = onJSON;
    this.onBinary = onBinary;
    this.ready = new Promise((resolve) => (this._resolveReady = resolve));

    const proto = location.protocol === "https:" ? "wss" : "ws";
    this.ws = new WebSocket(`${proto}://${location.host}/ws`);
    this.ws.binaryType = "arraybuffer";

    this._open = false;
    this._wantJoin = false;
    this.ws.addEventListener("open", () => {
      this._open = true;
      if (this._wantJoin) this.sendJSON({ type: "join", room: this.room });
      this._resolveReady();
    });

    this.ws.addEventListener("message", (ev) => {
      if (typeof ev.data === "string") {
        let msg;
        try {
          msg = JSON.parse(ev.data);
        } catch {
          return;
        }
        this.onJSON(msg);
      } else {
        // ArrayBuffer (binaryType set above)
        this.onBinary(ev.data);
      }
    });
  }

  // Announce ourselves to the room. Call once the local camera is ready so the
  // offer we may be asked to make already has tracks to send. Safe to call
  // before the socket opens — it is deferred until "open".
  join() {
    if (this._open) {
      this.sendJSON({ type: "join", room: this.room });
    } else {
      this._wantJoin = true;
    }
  }

  sendJSON(obj) {
    this.ws.send(JSON.stringify(obj));
  }

  sendBinary(arrayBuffer) {
    this.ws.send(arrayBuffer);
  }
}
