package main

import (
	"context"
	"flag"
	"log"
	"os"
	"strings"
	"time"

	"github.com/peixotomdb/deadletter/internal/config"
	"github.com/peixotomdb/deadletter/internal/events"
	"github.com/peixotomdb/deadletter/internal/httpapi"
	"github.com/peixotomdb/deadletter/internal/replay"
	"github.com/peixotomdb/deadletter/internal/retention"
	"github.com/peixotomdb/deadletter/internal/smtp"
	"github.com/peixotomdb/deadletter/internal/storage"
)

const version = "v1.1"

func main() {
	addr := flag.String("addr", ":1025", "TCP address to listen on for SMTP")
	httpAddr := flag.String("http-addr", ":8025", "HTTP API address")
	dataDir := flag.String("data-dir", "data", "directory to store captured emails")
	httpAllowOrigins := flag.String("http-allow-origins", "*", "comma-separated list of allowed CORS origins (use * for all)")
	configPath := flag.String("config-path", "deadletter-config.json", "path to the JSON config file")
	uiDir := flag.String("ui-dir", os.Getenv("DEADLETTER_UI_DIR"), "path to static UI assets to serve from the HTTP API")
	flag.Parse()

	logger := log.New(os.Stdout, "", log.LstdFlags)
	saver := &storage.Saver{Root: *dataDir}
	emails, err := saver.List()
	if err != nil {
		logger.Fatalf("load emails: %v", err)
	}
	index := storage.BuildIndex(emails)

	cfgStore, err := config.NewStore(*configPath)
	if err != nil {
		logger.Fatalf("config: %v", err)
	}

	bus := events.NewBus()
	replaySvc := replay.NewService(saver, index, cfgStore, logger, bus)
	retentionManager := retention.NewManager(retention.Options{
		Saver:  saver,
		Index:  index,
		Config: cfgStore,
		Events: bus,
		Logger: logger,
	})

	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	retentionManager.Start(ctx, time.Hour)

	smtpServer := smtp.NewServer(*addr, logger, saver, index, bus)
	apiServer := httpapi.NewServer(httpapi.Options{
		Addr:          *httpAddr,
		Logger:        logger,
		Saver:         saver,
		Index:         index,
		Events:        bus,
		Origins:       parseOrigins(*httpAllowOrigins),
		ConfigStore:   cfgStore,
		ReplayService: replaySvc,
		Retention:     retentionManager,
		Version:       version,
		DataDir:       saver.Root,
		SMTPAddr:      *addr,
		StartedAt:     time.Now(),
		UIRoot:        strings.TrimSpace(*uiDir),
	})

	logger.Printf("deadletter %s data dir: %s", version, saver.Root)

	go func() {
		if err := smtpServer.ListenAndServe(); err != nil {
			logger.Fatalf("smtp server: %v", err)
		}
	}()

	if err := apiServer.ListenAndServe(); err != nil {
		logger.Fatalf("http server: %v", err)
	}
}

func parseOrigins(raw string) []string {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" || trimmed == "*" {
		return nil
	}

	parts := strings.Split(trimmed, ",")
	var origins []string
	for _, part := range parts {
		val := strings.TrimSpace(part)
		if val != "" {
			origins = append(origins, val)
		}
	}
	return origins
}
