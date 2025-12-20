package httpapi

import (
	"log"

	"github.com/peixotomdb/deadletter/internal/config"
	"github.com/peixotomdb/deadletter/internal/replay"
	"github.com/peixotomdb/deadletter/internal/storage"
)

// Server encapsulates the HTTP API dependencies.
type Server struct {
	Addr          string
	Logger        *log.Logger
	Saver         *storage.Saver
	Origins       []string
	ConfigStore   *config.Store
	ReplayService *replay.Service
	Version       string
	DataDir       string
	SMTPAddr      string
}

// Options drives the HTTP API server configuration.
type Options struct {
	Addr          string
	Logger        *log.Logger
	Saver         *storage.Saver
	Origins       []string
	ConfigStore   *config.Store
	ReplayService *replay.Service
	Version       string
	DataDir       string
	SMTPAddr      string
}

// NewServer configures a new HTTP API server backed by the storage layer.
func NewServer(opts Options) *Server {
	addr := opts.Addr
	if addr == "" {
		addr = ":8025"
	}
	logger := opts.Logger
	if logger == nil {
		logger = log.Default()
	}

	return &Server{
		Addr:          addr,
		Logger:        logger,
		Saver:         opts.Saver,
		Origins:       opts.Origins,
		ConfigStore:   opts.ConfigStore,
		ReplayService: opts.ReplayService,
		Version:       opts.Version,
		DataDir:       opts.DataDir,
		SMTPAddr:      opts.SMTPAddr,
	}
}

// ListenAndServe boots the Gin router and blocks while serving requests.
func (s *Server) ListenAndServe() error {
	router := s.buildRouter()
	s.Logger.Printf("deadletter http api listening on %s", s.Addr)
	return router.Run(s.Addr)
}
