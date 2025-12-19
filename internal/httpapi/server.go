package httpapi

import (
	"log"

	"github.com/peixotomdb/deadletter/internal/storage"
)

// Server encapsulates the HTTP API dependencies.
type Server struct {
	Addr    string
	Logger  *log.Logger
	Saver   *storage.Saver
	Origins []string
}

// NewServer configures a new HTTP API server backed by the storage layer.
func NewServer(addr string, logger *log.Logger, saver *storage.Saver, origins []string) *Server {
	if addr == "" {
		addr = ":8025"
	}
	if logger == nil {
		logger = log.Default()
	}

	return &Server{
		Addr:    addr,
		Logger:  logger,
		Saver:   saver,
		Origins: origins,
	}
}

// ListenAndServe boots the Gin router and blocks while serving requests.
func (s *Server) ListenAndServe() error {
	router := s.buildRouter()
	s.Logger.Printf("deadletter http api listening on %s", s.Addr)
	return router.Run(s.Addr)
}
