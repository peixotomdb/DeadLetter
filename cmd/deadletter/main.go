package main

import (
	"flag"
	"log"
	"os"
	"strings"

	"github.com/peixotomdb/deadletter/internal/httpapi"
	"github.com/peixotomdb/deadletter/internal/smtp"
	"github.com/peixotomdb/deadletter/internal/storage"
)

const version = "v0.3-dev"

func main() {
	addr := flag.String("addr", ":1025", "TCP address to listen on for SMTP")
	httpAddr := flag.String("http-addr", ":8025", "HTTP API address")
	dataDir := flag.String("data-dir", "data", "directory to store captured emails")
	httpAllowOrigins := flag.String("http-allow-origins", "*", "comma-separated list of allowed CORS origins (use * for all)")
	flag.Parse()

	logger := log.New(os.Stdout, "", log.LstdFlags)
	saver := &storage.Saver{Root: *dataDir}

	smtpServer := smtp.NewServer(*addr, logger, saver)
	apiServer := httpapi.NewServer(*httpAddr, logger, saver, parseOrigins(*httpAllowOrigins))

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
