// Package httpapi exposes the HTTP API consumed by the web UI, deadletterctl
// and the menu bar app. It is built on Gin and groups handlers by surface:
// emails, config, Kafka, Redis, webhooks, updates and health. Live views use
// Server-Sent Events backed by the events bus. The package also serves the
// static UI from the embedded bundle or a directory on disk.
package httpapi

import (
	"io/fs"
	"log"
	"time"

	"github.com/peixotomdb/deadletter/internal/config"
	"github.com/peixotomdb/deadletter/internal/events"
	"github.com/peixotomdb/deadletter/internal/kafka"
	redisclient "github.com/peixotomdb/deadletter/internal/redis"
	"github.com/peixotomdb/deadletter/internal/replay"
	"github.com/peixotomdb/deadletter/internal/retention"
	"github.com/peixotomdb/deadletter/internal/storage"
	"github.com/peixotomdb/deadletter/internal/webhook"
)

// Server encapsulates the HTTP API dependencies.
type Server struct {
	Addr             string
	Logger           *log.Logger
	Saver            *storage.Saver
	Index            *storage.Index
	Events           *events.Bus
	Origins          []string
	ConfigStore      *config.Store
	ReplayService    *replay.Service
	Retention        *retention.Manager
	Version          string
	DataDir          string
	SMTPAddr         string
	StartedAt        time.Time
	UIRoot           string
	UIFS             fs.FS
	KafkaClient      *kafka.Client
	SchemaRegistry   *kafka.SchemaRegistryClient
	RedisClient      *redisclient.Client
	WebhookStore     *webhook.Store
	WebhookIndex     *webhook.Index
	WebhookForwarder *webhook.Forwarder
}

// Options drives the HTTP API server configuration.
type Options struct {
	Addr             string
	Logger           *log.Logger
	Saver            *storage.Saver
	Index            *storage.Index
	Events           *events.Bus
	Origins          []string
	ConfigStore      *config.Store
	ReplayService    *replay.Service
	Retention        *retention.Manager
	Version          string
	DataDir          string
	SMTPAddr         string
	StartedAt        time.Time
	UIRoot           string
	UIFS             fs.FS
	KafkaClient      *kafka.Client
	SchemaRegistry   *kafka.SchemaRegistryClient
	RedisClient      *redisclient.Client
	WebhookStore     *webhook.Store
	WebhookIndex     *webhook.Index
	WebhookForwarder *webhook.Forwarder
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
		Addr:             addr,
		Logger:           logger,
		Saver:            opts.Saver,
		Index:            opts.Index,
		Events:           opts.Events,
		Origins:          opts.Origins,
		ConfigStore:      opts.ConfigStore,
		ReplayService:    opts.ReplayService,
		Retention:        opts.Retention,
		Version:          opts.Version,
		DataDir:          opts.DataDir,
		SMTPAddr:         opts.SMTPAddr,
		StartedAt:        opts.StartedAt,
		UIRoot:           opts.UIRoot,
		UIFS:             opts.UIFS,
		KafkaClient:      opts.KafkaClient,
		SchemaRegistry:   opts.SchemaRegistry,
		RedisClient:      opts.RedisClient,
		WebhookStore:     opts.WebhookStore,
		WebhookIndex:     opts.WebhookIndex,
		WebhookForwarder: opts.WebhookForwarder,
	}
}

// ListenAndServe boots the Gin router and blocks while serving requests.
func (s *Server) ListenAndServe() error {
	router := s.buildRouter()
	s.Logger.Printf("deadletter http api listening on %s", s.Addr)
	return router.Run(s.Addr)
}
