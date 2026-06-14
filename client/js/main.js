// main.js — entry point. Wires signaling, WebRTC, recording and MSE playback,
// and binds the two record buttons (local / remote stream).

import { Signaling } from "./signaling.js";
import { PeerConnection } from "./webrtc.js";
import { Recorder } from "./recorder.js";
import { Playback } from "./playback.js";

const statusEl = document.getElementById("status");
const roomLabelEl = document.getElementById("roomLabel");
const localVideo = document.getElementById("localVideo");
const remoteVideo = document.getElementById("remoteVideo");
const playbackVideo = document.getElementById("playbackVideo");
const playbackHint = document.getElementById("playbackHint");
const recButtons = [...document.querySelectorAll("button.rec")];
const remoteBtn = recButtons.find((b) => b.dataset.target === "remote");

const setStatus = (t) => (statusEl.textContent = t);

// Resolve the room from ?room=, defaulting to "default".
const room = new URLSearchParams(location.search).get("room") || "default";
roomLabelEl.textContent = room;

const playback = new Playback(playbackVideo, (t) => (playbackHint.textContent = t));

async function main() {
  const peer = new PeerConnection(null, (stream) => {
    remoteVideo.srcObject = stream;
    remoteBtn.disabled = false;
    setStatus("Peer connected.");
  });

  // Route incoming signaling messages. Defined before Signaling is constructed
  // so no early "joined" message can be missed during the camera prompt.
  async function handleSignal(msg) {
    console.log("Signal:", msg);
    switch (msg.type) {
      case "joined":
        if (msg.initiator) await peer.makeOffer();
        break;
      case "peer-joined":
        // The other side will send us an offer; nothing to do.
        break;
      case "offer":
        await peer.handleOffer(msg.sdp);
        break;
      case "answer":
        await peer.handleAnswer(msg.sdp);
        break;
      case "candidate":
        await peer.handleCandidate(msg.candidate);
        break;
      case "peer-left":
        peer.reset();
        remoteVideo.srcObject = null;
        remoteBtn.disabled = true;
        setStatus("Peer left. Waiting for a peer…");
        break;
      case "media-begin":
        playback.begin(msg.mime);
        break;
      case "media-end":
        playback.end();
        break;
    }
  }

  // Connect signaling. Binary frames are echoed recordings → MSE playback.
  const signaling = new Signaling(room, handleSignal, (buf) =>
    playback.append(buf)
  );
  peer.signaling = signaling;

  const recorder = new Recorder(signaling);

  // Camera up before any negotiation so addTrack has tracks to send. The
  // signaling handler already routes "joined"/offers even if they land first
  // (makeOffer/handleOffer call _createPeer which uses localStream — so we must
  // have the camera before sending join). We therefore start the camera first,
  // then join.
  try {
    await peer.startCamera(localVideo);
  } catch (err) {
    setStatus("Camera/mic permission denied: " + err.message);
    return;
  }
  setStatus("Waiting for a peer… (open this URL in another tab)");
  signaling.join();

  // Wire record buttons. Each toggles recording on its source stream and
  // streams the result through the server into the MSE playback panel.
  function resetButtons() {
    for (const btn of recButtons) {
      btn.classList.remove("recording");
      const target = btn.dataset.target;
      btn.textContent =
        target === "local" ? "● Record local" : "● Record remote";
      btn.disabled = target === "remote" && !peer.remoteStream;
    }
  }

  for (const btn of recButtons) {
    btn.addEventListener("click", () => {
      if (recorder.recording) {
        recorder.stop();
        resetButtons();
        return;
      }
      const stream =
        btn.dataset.target === "local" ? peer.localStream : peer.remoteStream;
      if (!stream) {
        setStatus("No stream to record yet.");
        return;
      }
      recorder.start(stream);
      for (const other of recButtons) {
        if (other !== btn) other.disabled = true;
      }
      btn.classList.add("recording");
      btn.textContent = "■ Stop";
    });
  }
}

main().catch((err) => setStatus("Error: " + err.message));
