// Package config persists the runtime configuration (replay target, retention,
// Kafka, Redis and webhook settings) as a single JSON file. The Store is safe
// for concurrent use; every setter writes the file back atomically so changes
// made from the UI survive restarts.
package config

import (
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"sync"
)

// KafkaConfig holds Kafka cluster connection settings.
type KafkaConfig struct {
	Brokers           []string        `json:"brokers"`
	SASL              KafkaSASLConfig `json:"sasl"`
	TLS               KafkaTLSConfig  `json:"tls"`
	SchemaRegistryURL string          `json:"schema_registry_url"`
}

// KafkaSASLConfig holds SASL auth settings for Kafka.
type KafkaSASLConfig struct {
	Enabled   bool   `json:"enabled"`
	Mechanism string `json:"mechanism"`
	Username  string `json:"username"`
	Password  string `json:"password"`
}

// KafkaTLSConfig holds TLS settings for Kafka.
type KafkaTLSConfig struct {
	Enabled            bool `json:"enabled"`
	InsecureSkipVerify bool `json:"insecure_skip_verify"`
}

// RedisConfig holds Redis connection settings.
type RedisConfig struct {
	Addr     string `json:"addr"`
	Password string `json:"password,omitempty"`
	DB       int    `json:"db"`
}

// WebhookConfig holds webhook capture settings.
type WebhookConfig struct {
	Forward            WebhookForwardConfig  `json:"forward"`
	Response           WebhookResponseConfig `json:"response"`
	VerificationSecret string                `json:"verification_secret,omitempty"`
}

// WebhookForwardConfig holds forwarding settings.
type WebhookForwardConfig struct {
	Enabled        bool   `json:"enabled"`
	TargetURL      string `json:"target_url"`
	TimeoutSeconds int    `json:"timeout_seconds"`
	RetryCount     int    `json:"retry_count"`
	RetryDelayMs   int    `json:"retry_delay_ms"`
}

// WebhookResponseConfig controls what the catch-all endpoint responds with.
type WebhookResponseConfig struct {
	StatusCode int    `json:"status_code"`
	Body       string `json:"body"`
}

// DefaultWebhookConfig returns safe defaults for webhooks.
func DefaultWebhookConfig() WebhookConfig {
	return WebhookConfig{
		Forward: WebhookForwardConfig{
			Enabled:        false,
			TargetURL:      "",
			TimeoutSeconds: 30,
			RetryCount:     0,
			RetryDelayMs:   1000,
		},
		Response: WebhookResponseConfig{
			StatusCode: 200,
			Body:       `{"status":"ok"}`,
		},
	}
}

// Settings bundles all configurable pieces of the daemon.
type Settings struct {
	Replay    ReplayConfig    `json:"replay"`
	Retention RetentionConfig `json:"retention"`
	Kafka     KafkaConfig     `json:"kafka"`
	Redis     RedisConfig     `json:"redis"`
	Webhook   WebhookConfig   `json:"webhook"`
}

// ReplayConfig describes SMTP replay behaviour.
type ReplayConfig struct {
	Enabled        bool   `json:"enabled"`
	Host           string `json:"host"`
	Port           int    `json:"port"`
	HELONickname   string `json:"helo"`
	TimeoutSeconds int    `json:"timeout_seconds"`
}

// Store keeps configuration in memory and optionally persists it to disk.
type Store struct {
	mu       sync.RWMutex
	path     string
	settings Settings
}

// NewStore loads settings from the provided path or uses defaults if file missing.
func NewStore(path string) (*Store, error) {
	s := &Store{
		path: path,
		settings: Settings{
			Replay:    DefaultReplayConfig(),
			Retention: DefaultRetentionConfig(),
		},
	}

	if path == "" {
		return s, nil
	}

	data, err := os.ReadFile(path)
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return s, nil
		}
		return nil, fmt.Errorf("read config: %w", err)
	}

	if err := json.Unmarshal(data, &s.settings); err != nil {
		return nil, fmt.Errorf("parse config: %w", err)
	}

	s.settings.Retention = normalizeRetention(s.settings.Retention)

	return s, nil
}

// DefaultReplayConfig returns safe defaults for replay.
func DefaultReplayConfig() ReplayConfig {
	return ReplayConfig{
		Enabled:        false,
		Host:           "localhost",
		Port:           1025,
		HELONickname:   "deadletter",
		TimeoutSeconds: 30,
	}
}

// Replay returns a copy of the current replay config.
func (s *Store) Replay() ReplayConfig {
	s.mu.RLock()
	defer s.mu.RUnlock()
	return s.settings.Replay
}

// RetentionConfig describes how long emails are kept on disk.
type RetentionConfig struct {
	Minutes int `json:"minutes,omitempty"`
	Days    int `json:"days,omitempty"`
}

// DefaultRetentionConfig returns safe defaults for retention.
func DefaultRetentionConfig() RetentionConfig {
	return RetentionConfig{Minutes: 3 * 24 * 60}
}

// Kafka returns the Kafka configuration.
func (s *Store) Kafka() KafkaConfig {
	s.mu.RLock()
	defer s.mu.RUnlock()
	return s.settings.Kafka
}

// Redis returns the Redis configuration.
func (s *Store) Redis() RedisConfig {
	s.mu.RLock()
	defer s.mu.RUnlock()
	return s.settings.Redis
}

// Webhook returns the webhook configuration.
func (s *Store) Webhook() WebhookConfig {
	s.mu.RLock()
	defer s.mu.RUnlock()
	cfg := s.settings.Webhook
	if cfg.Response.StatusCode == 0 {
		cfg.Response.StatusCode = 200
	}
	return cfg
}

// UpdateWebhook stores new webhook settings and persists.
func (s *Store) UpdateWebhook(cfg WebhookConfig) (WebhookConfig, error) {
	if cfg.Response.StatusCode < 100 || cfg.Response.StatusCode > 599 {
		cfg.Response.StatusCode = 200
	}
	if cfg.Forward.TimeoutSeconds <= 0 {
		cfg.Forward.TimeoutSeconds = 30
	}
	if cfg.Forward.RetryDelayMs <= 0 {
		cfg.Forward.RetryDelayMs = 1000
	}

	s.mu.Lock()
	defer s.mu.Unlock()
	s.settings.Webhook = cfg

	if err := s.persist(); err != nil {
		return WebhookConfig{}, err
	}
	return s.settings.Webhook, nil
}

// UpdateRedis stores new Redis settings and persists.
func (s *Store) UpdateRedis(cfg interface{}) {
	s.mu.Lock()
	defer s.mu.Unlock()
	data, err := json.Marshal(cfg)
	if err != nil {
		return
	}
	var rc RedisConfig
	if err := json.Unmarshal(data, &rc); err != nil {
		return
	}
	s.settings.Redis = rc
	s.persist()
}

// UpdateKafka stores new Kafka settings and persists.
func (s *Store) UpdateKafka(cfg interface{}) {
	s.mu.Lock()
	defer s.mu.Unlock()
	// Accept the kafka.ClusterConfig via duck-typing to avoid circular imports.
	// We serialize+deserialize through JSON.
	data, err := json.Marshal(cfg)
	if err != nil {
		return
	}
	var kc KafkaConfig
	if err := json.Unmarshal(data, &kc); err != nil {
		return
	}
	s.settings.Kafka = kc
	s.persist()
}

// Retention returns the retention configuration.
func (s *Store) Retention() RetentionConfig {
	s.mu.RLock()
	defer s.mu.RUnlock()
	return normalizeRetention(s.settings.Retention)
}

// UpdateReplay validates and replaces replay configuration, persisting if needed.
func (s *Store) UpdateReplay(cfg ReplayConfig) (ReplayConfig, error) {
	if err := validateReplay(cfg); err != nil {
		return ReplayConfig{}, err
	}

	s.mu.Lock()
	defer s.mu.Unlock()
	s.settings.Replay = cfg

	if err := s.persist(); err != nil {
		return ReplayConfig{}, err
	}

	return s.settings.Replay, nil
}

// UpdateRetention stores the new retention policy.
func (s *Store) UpdateRetention(cfg RetentionConfig) (RetentionConfig, error) {
	if err := validateRetention(cfg); err != nil {
		return RetentionConfig{}, err
	}

	s.mu.Lock()
	defer s.mu.Unlock()
	s.settings.Retention = normalizeRetention(cfg)

	if err := s.persist(); err != nil {
		return RetentionConfig{}, err
	}

	return s.settings.Retention, nil
}

func validateReplay(cfg ReplayConfig) error {
	if cfg.Host == "" {
		return errors.New("host cannot be empty")
	}
	if cfg.Port <= 0 || cfg.Port > 65535 {
		return errors.New("port must be between 1 and 65535")
	}
	if cfg.HELONickname == "" {
		return errors.New("helo cannot be empty")
	}
	if cfg.TimeoutSeconds <= 0 {
		return errors.New("timeout_seconds must be greater than zero")
	}
	return nil
}

func validateRetention(cfg RetentionConfig) error {
	cfg = normalizeRetention(cfg)
	if cfg.Minutes <= 0 {
		return errors.New("retention minutes must be greater than zero")
	}
	if cfg.Minutes > maxRetentionMinutes {
		return errors.New("retention cannot exceed 365 days")
	}
	return nil
}

const maxRetentionMinutes = 365 * 24 * 60

func normalizeRetention(cfg RetentionConfig) RetentionConfig {
	if cfg.Minutes <= 0 && cfg.Days > 0 {
		cfg.Minutes = cfg.Days * 24 * 60
	}
	if cfg.Minutes <= 0 {
		cfg.Minutes = DefaultRetentionConfig().Minutes
	}
	if cfg.Minutes > maxRetentionMinutes {
		cfg.Minutes = maxRetentionMinutes
	}
	cfg.Days = 0
	return cfg
}

func (s *Store) persist() error {
	if s.path == "" {
		return nil
	}

	data, err := json.MarshalIndent(s.settings, "", "  ")
	if err != nil {
		return fmt.Errorf("encode config: %w", err)
	}

	dir := filepath.Dir(s.path)
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return fmt.Errorf("create config dir: %w", err)
	}

	// Write to a temporary file in the same directory and rename it over the
	// target so readers never observe a partially written config.
	tmp, err := os.CreateTemp(dir, "."+filepath.Base(s.path)+".*.tmp")
	if err != nil {
		return fmt.Errorf("create temp config: %w", err)
	}
	tmpPath := tmp.Name()
	cleanup := func() { _ = os.Remove(tmpPath) }

	if _, err := tmp.Write(data); err != nil {
		_ = tmp.Close()
		cleanup()
		return fmt.Errorf("write config: %w", err)
	}
	if err := tmp.Close(); err != nil {
		cleanup()
		return fmt.Errorf("close config: %w", err)
	}
	if err := os.Chmod(tmpPath, 0o644); err != nil {
		cleanup()
		return fmt.Errorf("chmod config: %w", err)
	}
	if err := os.Rename(tmpPath, s.path); err != nil {
		cleanup()
		return fmt.Errorf("rename config: %w", err)
	}

	return nil
}
