package main

import (
	"encoding/json"
	"log"
	"net/http"
	"sync"

	"github.com/gorilla/websocket"
)

// signal is the envelope for text (JSON) signaling messages. Only Type is
// always present; the rest are populated depending on the message kind. Unknown
// fields are preserved on relay because we forward the raw bytes, not this struct.
type signal struct {
	Type string `json:"type"`
	Room string `json:"room,omitempty"`
}

// Client is a single connected browser tab.
type Client struct {
	conn    *websocket.Conn
	room    string
	writeMu sync.Mutex // gorilla forbids concurrent writers on one conn
}

// send writes one message to this client, serialized against other writers.
func (c *Client) send(messageType int, data []byte) {
	c.writeMu.Lock()
	defer c.writeMu.Unlock()
	if err := c.conn.WriteMessage(messageType, data); err != nil {
		log.Printf("write to client failed: %v", err)
	}
}

func (c *Client) sendJSON(v any) {
	data, err := json.Marshal(v)
	if err != nil {
		log.Printf("marshal failed: %v", err)
		return
	}
	c.send(websocket.TextMessage, data)
}

// Hub tracks rooms and the clients within each room.
type Hub struct {
	mu    sync.Mutex
	rooms map[string]map[*Client]bool
}

func NewHub() *Hub {
	return &Hub{rooms: make(map[string]map[*Client]bool)}
}

var upgrader = websocket.Upgrader{
	// Same-origin in the demo; allow any origin so two tabs / LAN peers connect.
	CheckOrigin: func(r *http.Request) bool { return true },
}

// HandleWS upgrades the connection and runs the per-client read loop.
func (h *Hub) HandleWS(w http.ResponseWriter, r *http.Request) {
	conn, err := upgrader.Upgrade(w, r, nil)
	if err != nil {
		log.Printf("upgrade failed: %v", err)
		return
	}
	c := &Client{conn: conn}
	defer h.leave(c)

	for {
		messageType, data, err := conn.ReadMessage()
		if err != nil {
			return // normal close or error: leave() runs via defer
		}

		switch messageType {
		case websocket.TextMessage:
			h.handleText(c, data)
		case websocket.BinaryMessage:
			// Recorded media bytes: echo straight back to the sender for MSE.
			c.send(websocket.BinaryMessage, data)
		}
	}
}

func (h *Hub) handleText(c *Client, data []byte) {
	var msg signal
	if err := json.Unmarshal(data, &msg); err != nil {
		log.Printf("bad json: %v", err)
		return
	}

	switch msg.Type {
	case "join":
		h.join(c, msg.Room)
	case "media-begin", "media-end":
		// Media bracket markers belong to the round-trip: echo to sender only.
		c.send(websocket.TextMessage, data)
	default:
		// offer / answer / candidate (and anything else): relay to the peer(s).
		h.relay(c, data)
	}
}

// join registers c in a room, tells it whether it should initiate the WebRTC
// offer (true when a peer is already present), and notifies existing peers.
func (h *Hub) join(c *Client, room string) {
	if room == "" {
		room = "default"
	}
	h.mu.Lock()
	if h.rooms[room] == nil {
		h.rooms[room] = make(map[*Client]bool)
	}
	hadPeer := len(h.rooms[room]) > 0
	h.rooms[room][c] = true
	c.room = room
	peers := make([]*Client, 0, len(h.rooms[room]))
	for peer := range h.rooms[room] {
		if peer != c {
			peers = append(peers, peer)
		}
	}
	h.mu.Unlock()

	log.Printf("client joined room %q (initiator=%v, peers=%d)", room, hadPeer, len(peers))
	c.sendJSON(map[string]any{"type": "joined", "initiator": hadPeer})
	for _, peer := range peers {
		peer.sendJSON(map[string]any{"type": "peer-joined"})
	}
}

// relay forwards a raw message to every other client in the sender's room.
func (h *Hub) relay(c *Client, data []byte) {
	h.mu.Lock()
	peers := make([]*Client, 0)
	for peer := range h.rooms[c.room] {
		if peer != c {
			peers = append(peers, peer)
		}
	}
	h.mu.Unlock()

	for _, peer := range peers {
		peer.send(websocket.TextMessage, data)
	}
}

// leave removes c, notifies remaining peers, and GCs empty rooms.
func (h *Hub) leave(c *Client) {
	c.conn.Close()
	if c.room == "" {
		return
	}
	h.mu.Lock()
	room := h.rooms[c.room]
	if room != nil {
		delete(room, c)
	}
	remaining := make([]*Client, 0, len(room))
	for peer := range room {
		remaining = append(remaining, peer)
	}
	if len(room) == 0 {
		delete(h.rooms, c.room)
	}
	h.mu.Unlock()

	log.Printf("client left room %q (remaining=%d)", c.room, len(remaining))
	for _, peer := range remaining {
		peer.sendJSON(map[string]any{"type": "peer-left"})
	}
}
