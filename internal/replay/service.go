package replay

import (
	"context"
	"fmt"
	"log"
	"net"
	"net/mail"
	"net/smtp"
	"strings"
	"time"

	"github.com/peixotomdb/deadletter/internal/config"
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
	config *config.Store
	logger *log.Logger
}

// NewService builds a replay Service.
func NewService(saver *storage.Saver, cfg *config.Store, logger *log.Logger) *Service {
	return &Service{
		saver:  saver,
		config: cfg,
		logger: logger,
	}
}

// Replay sends the stored email to the configured destination.
func (s *Service) Replay(ctx context.Context, id string) (*Result, error) {
	cfg := s.config.Replay()
	if !cfg.Enabled {
		return nil, fmt.Errorf("replay disabled")
	}
	if s.saver == nil {
		return nil, fmt.Errorf("storage unavailable")
	}

	meta, err := s.saver.LoadMetadata(id)
	if err != nil {
		return nil, fmt.Errorf("metadata: %w", err)
	}
	raw, err := s.saver.ReadRaw(id)
	if err != nil {
		return nil, fmt.Errorf("read raw: %w", err)
	}

	from, err := parseAddress(meta.From)
	if err != nil {
		return nil, fmt.Errorf("parse from: %w", err)
	}
	recipients := parseAddressList(meta.To)
	if len(recipients) == 0 {
		return nil, fmt.Errorf("no recipients found in metadata")
	}

	addr := fmt.Sprintf("%s:%d", cfg.Host, cfg.Port)
	timeout := time.Duration(cfg.TimeoutSeconds) * time.Second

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

	return &Result{
		ID:           id,
		Success:      true,
		Message:      "replay completed",
		Destination:  addr,
		EnvelopeFrom: from,
		EnvelopeTo:   recipients,
		DurationMs:   duration,
	}, nil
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
