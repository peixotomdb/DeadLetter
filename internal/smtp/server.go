package smtp

import (
	"fmt"
	"log"
	"net"
)

// Server listens for SMTP clients and spawns a Session for every connection.
type Server struct {
	Addr   string
	Logger *log.Logger
}

// NewServer builds a Server with sensible defaults for address and logging.
func NewServer(addr string, logger *log.Logger) *Server {
	if addr == "" {
		addr = ":1025"
	}

	if logger == nil {
		logger = log.Default()
	}

	return &Server{
		Addr:   addr,
		Logger: logger,
	}
}

// ListenAndServe binds to the configured address and serves SMTP requests.
func (s *Server) ListenAndServe() error {
	ln, err := net.Listen("tcp", s.Addr)
	if err != nil {
		return fmt.Errorf("listen: %w", err)
	}
	defer ln.Close()

	s.Logger.Printf("deadletter %v listening on %s", "v0.1", s.Addr)

	for {
		conn, err := ln.Accept()
		if err != nil {
			s.Logger.Printf("accept error: %v", err)
			continue
		}

		go newSession(conn, s.Logger).handle()
	}
}
