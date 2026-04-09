package main

import (
	"context"
	"flag"
	"log"
	"os"
	"path/filepath"
	"strings"
	"time"

	"github.com/peixotomdb/deadletter/internal/config"
	"github.com/peixotomdb/deadletter/internal/events"
	"github.com/peixotomdb/deadletter/internal/httpapi"
	"github.com/peixotomdb/deadletter/internal/kafka"
	redisclient "github.com/peixotomdb/deadletter/internal/redis"
	"github.com/peixotomdb/deadletter/internal/replay"
	"github.com/peixotomdb/deadletter/internal/retention"
	"github.com/peixotomdb/deadletter/internal/smtp"
	"github.com/peixotomdb/deadletter/internal/storage"
	"github.com/peixotomdb/deadletter/internal/webhook"
)

const defaultVersion = "v1.2.0"

func main() {
	version := resolveVersion()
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

	// Kafka client – env vars override persisted config.
	kafkaCfg := cfgStore.Kafka()
	if envBrokers := os.Getenv("KAFKA_BROKERS"); envBrokers != "" {
		kafkaCfg.Brokers = strings.Split(envBrokers, ",")
	}
	if envSR := os.Getenv("SCHEMA_REGISTRY_URL"); envSR != "" {
		kafkaCfg.SchemaRegistryURL = envSR
	}
	var kafkaClient *kafka.Client
	var schemaRegistry *kafka.SchemaRegistryClient
	if len(kafkaCfg.Brokers) > 0 && kafkaCfg.Brokers[0] != "" {
		kafkaClient = kafka.NewClient(kafka.ClusterConfig{
			Brokers: kafkaCfg.Brokers,
			SASL: kafka.SASLConfig{
				Enabled:   kafkaCfg.SASL.Enabled,
				Mechanism: kafkaCfg.SASL.Mechanism,
				Username:  kafkaCfg.SASL.Username,
				Password:  kafkaCfg.SASL.Password,
			},
			TLS: kafka.TLSConfig{
				Enabled:            kafkaCfg.TLS.Enabled,
				InsecureSkipVerify: kafkaCfg.TLS.InsecureSkipVerify,
			},
		})
		logger.Printf("kafka client configured for brokers: %v", kafkaCfg.Brokers)
	} else {
		kafkaClient = kafka.NewClient(kafka.DefaultClusterConfig())
		logger.Printf("kafka client configured with defaults (localhost:9092)")
	}
	if kafkaCfg.SchemaRegistryURL != "" {
		schemaRegistry = kafka.NewSchemaRegistryClient(kafkaCfg.SchemaRegistryURL)
		logger.Printf("schema registry configured: %s", kafkaCfg.SchemaRegistryURL)
	}

	// Redis client – env vars override persisted config.
	redisCfg := cfgStore.Redis()
	if envRedis := os.Getenv("REDIS_ADDR"); envRedis != "" {
		redisCfg.Addr = envRedis
	}
	if envRedisPW := os.Getenv("REDIS_PASSWORD"); envRedisPW != "" {
		redisCfg.Password = envRedisPW
	}
	var redisClient *redisclient.Client
	if redisCfg.Addr != "" {
		redisClient = redisclient.NewClient(redisclient.Config{
			Addr:     redisCfg.Addr,
			Password: redisCfg.Password,
			DB:       redisCfg.DB,
		})
		logger.Printf("redis client configured for %s", redisCfg.Addr)
	} else {
		redisClient = redisclient.NewClient(redisclient.DefaultConfig())
		logger.Printf("redis client configured with defaults (localhost:6379)")
	}

	// Webhook store – uses a subdirectory under data.
	webhookStore := &webhook.Store{Root: filepath.Join(*dataDir, "webhooks")}
	existingWebhooks, err := webhookStore.List()
	if err != nil {
		logger.Printf("webhook load: %v (starting fresh)", err)
		existingWebhooks = nil
	}
	webhookIndex := webhook.BuildIndex(existingWebhooks)
	webhookForwarder := webhook.NewForwarder(webhookStore, webhookIndex, logger, bus)
	logger.Printf("webhook store ready: %d requests loaded", len(existingWebhooks))

	smtpServer := smtp.NewServer(*addr, logger, saver, index, bus)
	apiServer := httpapi.NewServer(httpapi.Options{
		Addr:           *httpAddr,
		Logger:         logger,
		Saver:          saver,
		Index:          index,
		Events:         bus,
		Origins:        parseOrigins(*httpAllowOrigins),
		ConfigStore:    cfgStore,
		ReplayService:  replaySvc,
		Retention:      retentionManager,
		Version:        version,
		DataDir:        saver.Root,
		SMTPAddr:       *addr,
		StartedAt:      time.Now(),
		UIRoot:         strings.TrimSpace(*uiDir),
		KafkaClient:    kafkaClient,
		SchemaRegistry: schemaRegistry,
		RedisClient:      redisClient,
		WebhookStore:     webhookStore,
		WebhookIndex:     webhookIndex,
		WebhookForwarder: webhookForwarder,
	})

	logger.Printf("deadletter %s data dir: %s", version, saver.Root)

	var watcher *kafka.Watcher
	if kafkaClient != nil {
		watcher = kafka.NewWatcher(kafkaClient, bus, logger)
		watcher.Start(ctx)
		logger.Printf("kafka watcher started")
	}

	go func() {
		if err := smtpServer.ListenAndServe(); err != nil {
			logger.Fatalf("smtp server: %v", err)
		}
	}()

	if err := apiServer.ListenAndServe(); err != nil {
		logger.Fatalf("http server: %v", err)
	}

	if watcher != nil {
		watcher.Stop()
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

func resolveVersion() string {
	if version := strings.TrimSpace(os.Getenv("DEADLETTER_VERSION")); version != "" {
		return version
	}
	return defaultVersion
}
