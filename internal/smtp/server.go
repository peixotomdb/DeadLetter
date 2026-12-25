// Package smtp implements the SMTP sink. It accepts any sender and recipient,
// never relays, and hands every completed DATA payload to the storage layer
// so it ends up on disk as a raw .eml plus a JSON sidecar.
package smtp

import (
	"errors"
	"fmt"
	"log"
	"net"

	"github.com/peixotomdb/deadletter/internal/events"
	"github.com/peixotomdb/deadletter/internal/storage"
)

// Server listens for SMTP clients and spawns a Session for every connection.
type Server struct {
	Addr   string
	Logger *log.Logger
	Saver  *storage.Saver
	Index  *storage.Index
	Events *events.Bus
}

// NewServer builds a Server with sensible defaults for address and logging.
func NewServer(addr string, logger *log.Logger, saver *storage.Saver, index *storage.Index, bus *events.Bus) *Server {
	if addr == "" {
		addr = ":1025"
	}

	if logger == nil {
		logger = log.Default()
	}

	return &Server{
		Addr:   addr,
		Logger: logger,
		Saver:  saver,
		Index:  index,
		Events: bus,
	}
}

// ListenAndServe binds to the configured address and serves SMTP requests.
func (s *Server) ListenAndServe() error {
	ln, err := net.Listen("tcp", s.Addr)
	if err != nil {
		return fmt.Errorf("listen: %w", err)
	}
	return s.Serve(ln)
}

// Serve accepts SMTP connections on an existing listener until it is closed.
// It lets callers bind the port themselves, for example on 127.0.0.1:0 in
// tests, and returns nil once the listener has been closed.
func (s *Server) Serve(ln net.Listener) error {
	defer ln.Close()

	s.Logger.Printf("deadletter smtp listening on %s", ln.Addr())

	for {
		conn, err := ln.Accept()
		if err != nil {
			if errors.Is(err, net.ErrClosed) {
				return nil
			}
			s.Logger.Printf("accept error: %v", err)
			continue
		}

		go newSession(conn, s.Logger, s.Saver, s.Index, s.Events).handle()
	}
}
