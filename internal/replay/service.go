// Package replay re-sends captured emails to a configured SMTP destination
// using the stored raw message, and records replay bookkeeping on the
// email's state sidecar.
package replay

import (
	"context"
	"fmt"
	"log"
	"net"
	"net/mail"
	"net/smtp"
	"os"
	"strings"
	"time"

	"github.com/peixotomdb/deadletter/internal/config"
	"github.com/peixotomdb/deadletter/internal/events"
	"github.com/peixotomdb/deadletter/internal/storage"
)

// Result captures the outcome of a replay attempt.
type Result struct {
	ID           string   `json:"id"`
	Success      bool     `json:"success"`
	Message      string   `json:"message"`
	Destination  string   `json:"destination"`
	EnvelopeFrom string   `json:"envelope_from"`
	EnvelopeTo   []string `json:"envelope_to"`
	DurationMs   int64    `json:"duration_ms"`
}

// Service replays captured emails to a destination SMTP server.
type Service struct {
	saver  *storage.Saver
	index  *storage.Index
	config *config.Store
	logger *log.Logger
	events *events.Bus
}

// NewService builds a replay Service.
func NewService(saver *storage.Saver, index *storage.Index, cfg *config.Store, logger *log.Logger, bus *events.Bus) *Service {
	return &Service{
		saver:  saver,
		index:  index,
		config: cfg,
		logger: logger,
		events: bus,
	}
}

// Replay sends the stored email to the configured destination.
func (s *Service) Replay(ctx context.Context, id string) (result *Result, err error) {
	var destination string
	defer func() {
		if err != nil {
			s.publishEvent("replay.failed", map[string]interface{}{
				"id":          id,
				"destination": destination,
				"error":       err.Error(),
			})
		}
	}()

	cfg := s.config.Replay()
	if !cfg.Enabled {
		return nil, fmt.Errorf("replay disabled")
	}
	if s.index == nil {
		return nil, fmt.Errorf("index unavailable")
	}

	email, ok := s.index.Get(id)
	if !ok {
		return nil, fmt.Errorf("email %s not indexed", id)
	}
	raw, err := os.ReadFile(email.Immutable.Paths.RawPath)
	if err != nil {
		return nil, fmt.Errorf("read raw: %w", err)
	}

	from, err := parseAddress(email.Immutable.Envelope.From)
	if err != nil {
		return nil, fmt.Errorf("parse from: %w", err)
	}
	recipients := parseAddressList(email.Immutable.Envelope.To)
	if len(recipients) == 0 {
		return nil, fmt.Errorf("no recipients found in metadata")
	}

	addr := fmt.Sprintf("%s:%d", cfg.Host, cfg.Port)
	destination = addr
	timeout := time.Duration(cfg.TimeoutSeconds) * time.Second

	s.publishEvent("replay.started", map[string]interface{}{
		"id":          id,
		"destination": destination,
	})

	dialer := &net.Dialer{Timeout: timeout}
	start := time.Now()

	conn, err := dialer.DialContext(ctx, "tcp", addr)
	if err != nil {
		return nil, fmt.Errorf("dial replay target: %w", err)
	}
	defer conn.Close()

	client, err := smtp.NewClient(conn, cfg.Host)
	if err != nil {
		return nil, fmt.Errorf("smtp client: %w", err)
	}
	defer client.Close()

	if err := client.Hello(cfg.HELONickname); err != nil {
		return nil, fmt.Errorf("helo: %w", err)
	}

	if err := client.Mail(from); err != nil {
		return nil, fmt.Errorf("mail from: %w", err)
	}
	for _, rcpt := range recipients {
		if err := client.Rcpt(rcpt); err != nil {
			return nil, fmt.Errorf("rcpt to %s: %w", rcpt, err)
		}
	}

	wc, err := client.Data()
	if err != nil {
		return nil, fmt.Errorf("data: %w", err)
	}
	if _, err := wc.Write(raw); err != nil {
		wc.Close()
		return nil, fmt.Errorf("write data: %w", err)
	}
	if err := wc.Close(); err != nil {
		return nil, fmt.Errorf("close data: %w", err)
	}

	if err := client.Quit(); err != nil {
		return nil, fmt.Errorf("quit: %w", err)
	}

	duration := time.Since(start).Milliseconds()

	s.logger.Printf("[deadletter] replayed email %s to %s", id, addr)

	result = &Result{
		ID:           id,
		Success:      true,
		Message:      "replay completed",
		Destination:  addr,
		EnvelopeFrom: from,
		EnvelopeTo:   recipients,
		DurationMs:   duration,
	}
	s.publishEvent("replay.completed", map[string]interface{}{
		"id":          id,
		"destination": destination,
		"duration_ms": duration,
	})

	email.State.ReplayCount++
	email.State.LastReplayed = time.Now().UTC()
	if s.saver != nil {
		_ = s.saver.UpdateState(email)
	}

	return result, nil
}

func (s *Service) publishEvent(eventType string, payload map[string]interface{}) {
	if s.events == nil {
		return
	}
	s.events.Publish(events.Event{
		Type:      eventType,
		Timestamp: time.Now().UTC(),
		Payload:   payload,
	})
}

func parseAddress(raw string) (string, error) {
	if strings.TrimSpace(raw) == "" {
		return "", fmt.Errorf("empty address")
	}
	addr, err := mail.ParseAddress(raw)
	if err != nil {
		// fallback to raw if it looks like email
		if strings.Contains(raw, "@") {
			return raw, nil
		}
		return "", err
	}
	return addr.Address, nil
}

func parseAddressList(list []string) []string {
	var result []string
	for _, raw := range list {
		addrs, err := mail.ParseAddressList(raw)
		if err != nil {
			if strings.Contains(raw, "@") {
				result = append(result, strings.TrimSpace(raw))
			}
			continue
		}
		for _, addr := range addrs {
			if addr.Address != "" {
				result = append(result, addr.Address)
			}
		}
	}
	return result
}
