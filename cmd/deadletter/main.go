// Command deadletter is the capture server: it listens for SMTP on one port,
// serves the HTTP API, the embedded web UI and the webhook catch-all on
// another, and optionally connects to Kafka and Redis as a client.
//
// Subcommands: up (default), init, update, version, help. Run
// `deadletter help` for the flag reference.
package main

import (
	"context"
	"flag"
	"fmt"
	"io"
	"log"
	"os"
	"path/filepath"
	"runtime/debug"
	"strings"
	"time"

	"github.com/peixotomdb/deadletter/internal/banner"
	"github.com/peixotomdb/deadletter/internal/config"
	"github.com/peixotomdb/deadletter/internal/events"
	"github.com/peixotomdb/deadletter/internal/firstrun"
	"github.com/peixotomdb/deadletter/internal/httpapi"
	"github.com/peixotomdb/deadletter/internal/kafka"
	redisclient "github.com/peixotomdb/deadletter/internal/redis"
	"github.com/peixotomdb/deadletter/internal/replay"
	"github.com/peixotomdb/deadletter/internal/retention"
	"github.com/peixotomdb/deadletter/internal/smtp"
	"github.com/peixotomdb/deadletter/internal/storage"
	"github.com/peixotomdb/deadletter/internal/ui"
	"github.com/peixotomdb/deadletter/internal/update"
	"github.com/peixotomdb/deadletter/internal/webhook"
	"github.com/peixotomdb/deadletter/internal/wizard"
)

const tagline = "Where messages go to rest"

// defaultVersion is overridden at release time via
// `-X main.defaultVersion=<version>` (see .goreleaser.yml). Must be a var, not
// a const, for the linker flag to take effect. Empty = fall back to VCS info.
var defaultVersion = ""

func main() {
	args := os.Args[1:]

	// Subcommand dispatch. No subcommand = `up` (back-compat with old flag-only invocations).
	if len(args) > 0 {
		switch args[0] {
		case "up", "start", "server":
			runUp(args[1:])
			return
		case "init", "setup":
			runInit(args[1:])
			return
		case "update", "upgrade", "self-update":
			runUpdate(args[1:])
			return
		case "version", "-v", "--version":
			fmt.Printf("deadletter %s\n", resolveVersion())
			return
		case "help", "-h", "--help":
			printHelp()
			return
		}
		if !strings.HasPrefix(args[0], "-") {
			fmt.Fprintf(os.Stderr, "unknown command: %s\n\n", args[0])
			printHelp()
			os.Exit(2)
		}
	}
	runUp(args)
}

func runInit(args []string) {
	fs := flag.NewFlagSet("init", flag.ExitOnError)
	configPath := fs.String("config-path", "deadletter-config.json", "where to write the config file")
	force := fs.Bool("force", false, "overwrite existing config without prompting")
	_ = fs.Parse(args)

	if _, err := wizard.Run(os.Stdin, os.Stdout, *configPath, *force); err != nil {
		fmt.Fprintf(os.Stderr, "init: %v\n", err)
		os.Exit(1)
	}
}

func runUpdate(args []string) {
	fs := flag.NewFlagSet("update", flag.ExitOnError)
	checkOnly := fs.Bool("check", false, "check for updates without installing")
	_ = fs.Parse(args)

	err := update.Run(update.Options{
		CurrentVersion: resolveVersion(),
		Out:            os.Stdout,
		CheckOnly:      *checkOnly,
	})
	if err != nil {
		fmt.Fprintf(os.Stderr, "update: %v\n", err)
		os.Exit(1)
	}
}

func printHelp() {
	fmt.Printf(`deadletter %s — %s

Usage:
  deadletter up [flags]        start the capture server (default)
  deadletter init [--force]    interactive first-run setup
  deadletter update [--check]  fetch and install the latest release
  deadletter version           print version and exit
  deadletter help              show this message

Flags (for 'up'):
  --smtp ADDR                  SMTP listen address     (default :1025)
  --http ADDR                  HTTP API + UI address   (default :8025)
  --kafka BROKERS              Kafka brokers, comma-separated
  --redis ADDR                 Redis address
  --data-dir PATH              where to store captures (default ./data)
  --config-path PATH           persisted config file   (default ./deadletter-config.json)
  --ui-dir PATH                static UI assets path   (env: DEADLETTER_UI_DIR)
  --http-allow-origins LIST    CORS allowlist          (default *)
  --no-color                   disable ANSI colors
  --quiet                      silence bullet output (still logs errors)

Example:
  deadletter up --smtp :1025 --kafka :9092 --redis :6379

Docs: https://github.com/peixotomdb/deadletter
`, resolveVersion(), tagline)
}

func runUp(args []string) {
	version := resolveVersion()

	fs := flag.NewFlagSet("up", flag.ExitOnError)
	addr := fs.String("smtp", ":1025", "SMTP listen address")
	// legacy alias
	addrLegacy := fs.String("addr", "", "alias for --smtp (legacy)")
	httpAddr := fs.String("http", ":8025", "HTTP API address")
	httpAddrLegacy := fs.String("http-addr", "", "alias for --http (legacy)")
	dataDir := fs.String("data-dir", "data", "directory to store captured emails")
	httpAllowOrigins := fs.String("http-allow-origins", "*", "comma-separated list of allowed CORS origins (use * for all)")
	configPath := fs.String("config-path", "deadletter-config.json", "path to the JSON config file")
	uiDir := fs.String("ui-dir", os.Getenv("DEADLETTER_UI_DIR"), "path to static UI assets to serve from the HTTP API")
	kafkaFlag := fs.String("kafka", "", "Kafka brokers, comma-separated (overrides config)")
	redisFlag := fs.String("redis", "", "Redis address (overrides config)")
	noColor := fs.Bool("no-color", false, "disable ANSI colors in boot output")
	quiet := fs.Bool("quiet", false, "silence pretty boot output")
	_ = fs.Parse(args)

	if *addrLegacy != "" {
		*addr = *addrLegacy
	}
	if *httpAddrLegacy != "" {
		*httpAddr = *httpAddrLegacy
	}
	if *noColor {
		os.Setenv("NO_COLOR", "1")
	}

	// First-run: if no config file and stdin is a TTY, run the wizard. In
	// non-interactive environments we silently proceed with defaults so
	// Docker/CI invocations keep working.
	if _, err := os.Stat(*configPath); os.IsNotExist(err) && isInteractive() {
		if _, werr := wizard.Run(os.Stdin, os.Stdout, *configPath, false); werr != nil {
			fmt.Fprintf(os.Stderr, "skipping setup: %v\n", werr)
		}
	}

	bootOut := io.Writer(os.Stdout)
	if *quiet {
		bootOut = io.Discard
	}
	boot := banner.New(bootOut)
	boot.Header(version, tagline)

	// Standard Go logger stays around for runtime logs but is muted during boot
	// to avoid mixing lines with the bullet output.
	logOut := io.Writer(os.Stdout)
	if !*quiet {
		logOut = io.Discard
	}
	logger := log.New(logOut, "", log.LstdFlags)

	saver := &storage.Saver{Root: *dataDir}
	emails, err := saver.List()
	if err != nil {
		boot.Err("storage", fmt.Sprintf("load emails: %v", err))
		os.Exit(1)
	}
	index := storage.BuildIndex(emails)
	boot.OK("storage", fmt.Sprintf("%s · %d captured", *dataDir, len(emails)))

	cfgStore, err := config.NewStore(*configPath)
	if err != nil {
		boot.Err("config", err.Error())
		os.Exit(1)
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

	// Kafka: flag > env > persisted config.
	kafkaCfg := cfgStore.Kafka()
	if *kafkaFlag != "" {
		kafkaCfg.Brokers = splitList(*kafkaFlag)
	} else if envBrokers := os.Getenv("KAFKA_BROKERS"); envBrokers != "" {
		kafkaCfg.Brokers = splitList(envBrokers)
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
		boot.OK("kafka", fmt.Sprintf("brokers %s", strings.Join(kafkaCfg.Brokers, ", ")))
	} else {
		kafkaClient = kafka.NewClient(kafka.DefaultClusterConfig())
		boot.Info("kafka", "not configured (default localhost:9092 used on first connect)")
	}
	if kafkaCfg.SchemaRegistryURL != "" {
		schemaRegistry = kafka.NewSchemaRegistryClient(kafkaCfg.SchemaRegistryURL)
		boot.OK("schemas", kafkaCfg.SchemaRegistryURL)
	}

	// Redis.
	redisCfg := cfgStore.Redis()
	if *redisFlag != "" {
		redisCfg.Addr = *redisFlag
	} else if envRedis := os.Getenv("REDIS_ADDR"); envRedis != "" {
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
		boot.OK("redis", redisCfg.Addr)
	} else {
		redisClient = redisclient.NewClient(redisclient.DefaultConfig())
		boot.Info("redis", "not configured (default localhost:6379 used on first connect)")
	}

	webhookStore := &webhook.Store{Root: filepath.Join(*dataDir, "webhooks")}
	existingWebhooks, err := webhookStore.List()
	if err != nil {
		boot.Warn("webhooks", fmt.Sprintf("load: %v (starting fresh)", err))
		existingWebhooks = nil
	}
	webhookIndex := webhook.BuildIndex(existingWebhooks)
	webhookForwarder := webhook.NewForwarder(webhookStore, webhookIndex, logger, bus)
	boot.OK("webhooks", fmt.Sprintf("listening on %s/webhooks/* · %d stored", *httpAddr, len(existingWebhooks)))

	smtpServer := smtp.NewServer(*addr, logger, saver, index, bus)
	apiServer := httpapi.NewServer(httpapi.Options{
		Addr:             *httpAddr,
		Logger:           logger,
		Saver:            saver,
		Index:            index,
		Events:           bus,
		Origins:          parseOrigins(*httpAllowOrigins),
		ConfigStore:      cfgStore,
		ReplayService:    replaySvc,
		Retention:        retentionManager,
		Version:          version,
		DataDir:          saver.Root,
		SMTPAddr:         *addr,
		StartedAt:        time.Now(),
		UIRoot:           strings.TrimSpace(*uiDir),
		UIFS:             ui.FS(),
		KafkaClient:      kafkaClient,
		SchemaRegistry:   schemaRegistry,
		RedisClient:      redisClient,
		WebhookStore:     webhookStore,
		WebhookIndex:     webhookIndex,
		WebhookForwarder: webhookForwarder,
	})

	boot.OK("smtp", fmt.Sprintf("listening on %s", *addr))
	boot.OK("api", fmt.Sprintf("http://localhost%s", *httpAddr))

	var watcher *kafka.Watcher
	if kafkaClient != nil {
		watcher = kafka.NewWatcher(kafkaClient, bus, logger)
		watcher.Start(ctx)
	}

	boot.Footer(uiURL(*httpAddr, *uiDir))

	if url := uiURL(*httpAddr, *uiDir); url != "" {
		go firstrun.OpenOnce(saver.Root, *httpAddr, url)
	}

	go func() {
		if err := smtpServer.ListenAndServe(); err != nil {
			log.Fatalf("smtp server: %v", err)
		}
	}()

	if err := apiServer.ListenAndServe(); err != nil {
		log.Fatalf("http server: %v", err)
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

func splitList(raw string) []string {
	parts := strings.Split(raw, ",")
	var out []string
	for _, p := range parts {
		v := strings.TrimSpace(p)
		if v != "" {
			out = append(out, v)
		}
	}
	return out
}

func uiURL(httpAddr, uiDir string) string {
	if strings.TrimSpace(uiDir) == "" && ui.FS() == nil {
		return ""
	}
	host := httpAddr
	if strings.HasPrefix(host, ":") {
		host = "localhost" + host
	}
	return "http://" + host
}

func isInteractive() bool {
	fi, err := os.Stdin.Stat()
	if err != nil {
		return false
	}
	if (fi.Mode() & os.ModeCharDevice) == 0 {
		return false
	}
	fo, err := os.Stdout.Stat()
	if err != nil {
		return false
	}
	return (fo.Mode() & os.ModeCharDevice) != 0
}

func resolveVersion() string {
	if version := strings.TrimSpace(os.Getenv("DEADLETTER_VERSION")); version != "" {
		return version
	}
	if defaultVersion != "" {
		return defaultVersion
	}
	return vcsVersion()
}

// vcsVersion derives a version string from the embedded build info. For
// release builds goreleaser sets defaultVersion via ldflags so this path is
// only hit by `go build` / `go install` (returns the module version, or a
// short commit + "-dirty" marker for local builds).
func vcsVersion() string {
	info, ok := debug.ReadBuildInfo()
	if !ok {
		return "dev"
	}
	if v := strings.TrimSpace(info.Main.Version); v != "" && v != "(devel)" {
		return v
	}

	var revision, modified string
	for _, s := range info.Settings {
		switch s.Key {
		case "vcs.revision":
			revision = s.Value
		case "vcs.modified":
			modified = s.Value
		}
	}
	if revision == "" {
		return "dev"
	}
	if len(revision) > 7 {
		revision = revision[:7]
	}
	if modified == "true" {
		return "dev-" + revision + "-dirty"
	}
	return "dev-" + revision
}
