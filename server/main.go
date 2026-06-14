// Command videobooth is a zero-config signaling + static-file server for the
// P2P Video Booth demo. It serves the client from ../client and relays WebRTC
// signaling (and recorded-media round-trips) between browsers over WebSocket.
package main

import (
	"log"
	"net/http"
	"os"
)

const (
	defaultAddr = ":8080"
	// defaultClientDir is relative to the working directory so the server can be
	// started with `go run .` from inside server/.
	defaultClientDir = "../client"
)

func main() {
	addr := envOr("ADDR", defaultAddr)
	clientDir := envOr("CLIENT_DIR", defaultClientDir)

	hub := NewHub()

	mux := http.NewServeMux()
	mux.HandleFunc("/ws", hub.HandleWS)
	mux.Handle("/", http.FileServer(http.Dir(clientDir)))

	log.Printf("serving client from %s", clientDir)
	log.Printf("listening on http://localhost%s  (open two tabs at /?room=test)", addr)
	if err := http.ListenAndServe(addr, mux); err != nil {
		log.Fatal(err)
	}
}

// envOr returns the value of environment variable key, or fallback if it is unset
// or empty.
func envOr(key, fallback string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	return fallback
}
