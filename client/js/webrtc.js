// webrtc.js — captures the local camera and manages the RTCPeerConnection.
// Roles are assigned by the server (the second peer to join is the initiator),
// so a minimal offer/answer + trickle-ICE exchange is enough for two peers.

export class PeerConnection {
  /**
   * @param {import('./signaling.js').Signaling} signaling
   * @param {(stream: MediaStream) => void} onRemoteStream
   */
  constructor(signaling, onRemoteStream) {
    this.signaling = signaling;
    this.onRemoteStream = onRemoteStream;
    this.localStream = null;
    this.remoteStream = null;
    this.pc = null;
  }

  async startCamera(videoEl) {
    this.localStream = await navigator.mediaDevices.getUserMedia({
      video: true,
      audio: true,
    });
    videoEl.srcObject = this.localStream;
    return this.localStream;
  }

  _createPeer() {
    if (this.pc) return this.pc;

    // Fully offline: no STUN/TURN, host candidates only (localhost / LAN).
    this.pc = new RTCPeerConnection({ iceServers: [] });

    for (const track of this.localStream.getTracks()) {
      this.pc.addTrack(track, this.localStream);
    }

    this.pc.addEventListener("icecandidate", (ev) => {
      if (ev.candidate) {
        this.signaling.sendJSON({
          type: "candidate",
          candidate: ev.candidate,
        });
      }
    });

    this.pc.addEventListener("track", (ev) => {
      if (!this.remoteStream) {
        this.remoteStream = new MediaStream();
        this.onRemoteStream(this.remoteStream);
      }
      this.remoteStream.addTrack(ev.track);
    });

    return this.pc;
  }

  // Called when this peer should initiate (a peer was already in the room).
  async makeOffer() {
    const pc = this._createPeer();
    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    this.signaling.sendJSON({ type: "offer", sdp: offer });
  }

  async handleOffer(sdp) {
    const pc = this._createPeer();
    await pc.setRemoteDescription(new RTCSessionDescription(sdp));
    const answer = await pc.createAnswer();
    await pc.setLocalDescription(answer);
    this.signaling.sendJSON({ type: "answer", sdp: answer });
  }

  async handleAnswer(sdp) {
    await this.pc.setRemoteDescription(new RTCSessionDescription(sdp));
  }

  async handleCandidate(candidate) {
    if (!this.pc) return;
    try {
      await this.pc.addIceCandidate(new RTCIceCandidate(candidate));
    } catch (err) {
      console.warn("addIceCandidate failed", err);
    }
  }

  reset() {
    if (this.pc) {
      this.pc.close();
      this.pc = null;
    }
    this.remoteStream = null;
  }
}
