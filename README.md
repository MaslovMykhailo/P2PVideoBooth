# Zero-Dependency P2P Video Booth

A lightweight peer-to-peer video chat with recording playback, built from scratch:

- **Go** does the signaling (relays WebRTC SDP + ICE between browsers) and serves
  the static client.
- **The browser** captures the webcam (`getUserMedia`), establishes the direct P2P
  connection (`RTCPeerConnection`), records clips (`MediaRecorder`), and replays
  them via **MediaSource Extensions** (`MediaSource` / `SourceBuffer`).

The **client has zero dependencies** — native ES modules, no bundler, no libraries.
The **server** uses a single Go dependency, `gorilla/websocket`.

## Architecture

```
 Browser tab A ───┐                          ┌─── Browser tab B
   getUserMedia    │   WebSocket signaling    │     getUserMedia
   RTCPeerConn  ◄──┤   (offer/answer/ICE)     ├──►  RTCPeerConn
   MediaRecorder   │      Go server (:8080)   │
   MediaSource     │   relays per named room  │
                   └──────────────────────────┘
            direct P2P media flows browser↔browser (not through Go)

 Recording round-trip (proves the MSE path):
   MediaRecorder ──webm chunks──► Go ──echo back──► MediaSource ──► <video>
```

- Signaling is **room-scoped**: clients join `?room=<id>` and the server only
  relays between peers in the same room.
- ICE is **fully offline**: `RTCPeerConnection({ iceServers: [] })`, host
  candidates only — works for two tabs on one machine or peers on the same LAN,
  with no internet and no STUN/TURN.
- **Recorded clips** (local or remote stream) are sent to the server as binary
  WebSocket frames, echoed straight back to the sender, and fed into a
  `MediaSource` for playback — exercising the full MSE pipeline.

## Layout

```
server/          Go signaling + static file server
  main.go          HTTP server: serves ../client and the /ws endpoint
  hub.go           rooms registry + relay rules + media echo
  go.mod / go.sum  single dep: github.com/gorilla/websocket
client/          zero-dependency browser app (native ESM)
  index.html       three video panels + record buttons
  css/style.css
  js/signaling.js  WebSocket wrapper (JSON text + binary media)
  js/webrtc.js     getUserMedia + RTCPeerConnection negotiation
  js/recorder.js   MediaRecorder → server
  js/playback.js   MediaSource Extensions sink
  js/main.js       wires it all together
```

## Run

```bash
cd server
go run .
```

Then open **two tabs** at:

```
http://localhost:8080/?room=test
```

Grant camera + microphone access in each tab. You should see your own feed in the
**Local** panel of each tab and the other tab's feed in **Remote**.

Click **● Record local** (or **● Record remote**) under either video, wait a few
seconds, then **■ Stop**. The clip is round-tripped through the Go server and
replayed in the **Playback** panel.

### Configuration (env vars)

| Var          | Default      | Purpose                        |
|--------------|--------------|--------------------------------|
| `ADDR`       | `:8080`      | listen address                 |
| `CLIENT_DIR` | `../client`  | directory of static client files |

## Notes & limitations

- `getUserMedia` requires a **secure context**. `http://localhost` qualifies, so the
  demo works over plain HTTP locally. To test across machines on a LAN, the page
  must be served over **HTTPS** (or use a localhost tunnel) or browsers will block
  camera access.
- Designed for **two peers per room** (the second to join initiates the offer).
- Recording uses WebM (VP8/Opus). The same container is required for MSE playback;
  the client picks the first supported WebM MIME type automatically.
