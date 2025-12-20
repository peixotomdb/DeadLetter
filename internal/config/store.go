package config

import (
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"sync"
)

// Settings bundles all configurable pieces of the daemon.
type Settings struct {
	Replay ReplayConfig `json:"replay"`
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
		path:     path,
		settings: Settings{Replay: DefaultReplayConfig()},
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

func (s *Store) persist() error {
	if s.path == "" {
		return nil
	}

	data, err := json.MarshalIndent(s.settings, "", "  ")
	if err != nil {
		return fmt.Errorf("encode config: %w", err)
	}

	if err := os.MkdirAll(filepath.Dir(s.path), 0o755); err != nil {
		return fmt.Errorf("create config dir: %w", err)
	}

	if err := os.WriteFile(s.path, data, 0o644); err != nil {
		return fmt.Errorf("write config: %w", err)
	}

	return nil
}
