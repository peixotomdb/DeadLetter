package webhook

import (
	"bytes"
	"context"
	"fmt"
	"io"
	"log"
	"net/http"
	"strings"
	"time"

	"github.com/peixotomdb/deadletter/internal/events"
)

// ForwardConfig holds forwarding settings.
type ForwardConfig struct {
	Enabled        bool   `json:"enabled"`
	TargetURL      string `json:"target_url"`
	TimeoutSeconds int    `json:"timeout_seconds"`
	RetryCount     int    `json:"retry_count"`
	RetryDelayMs   int    `json:"retry_delay_ms"`
}

// DefaultForwardConfig returns safe defaults.
func DefaultForwardConfig() ForwardConfig {
	return ForwardConfig{
		Enabled:        false,
		TargetURL:      "",
		TimeoutSeconds: 30,
		RetryCount:     0,
		RetryDelayMs:   1000,
	}
}

// ReplayResult captures the outcome of a webhook replay.
type ReplayResult struct {
	ID         string `json:"id"`
	Success    bool   `json:"success"`
	Message    string `json:"message"`
	URL        string `json:"url"`
	StatusCode int    `json:"status_code"`
	DurationMs int64  `json:"duration_ms"`
}

// Forwarder handles forwarding and replaying webhook requests.
type Forwarder struct {
	store  *Store
	index  *Index
	logger *log.Logger
	bus    *events.Bus
	client *http.Client
}

// NewForwarder creates a new webhook forwarder.
func NewForwarder(store *Store, index *Index, logger *log.Logger, bus *events.Bus) *Forwarder {
	return &Forwarder{
		store:  store,
		index:  index,
		logger: logger,
		bus:    bus,
		client: &http.Client{Timeout: 30 * time.Second},
	}
}

// Forward sends the webhook to the configured target URL.
func (f *Forwarder) Forward(ctx context.Context, req *Request, cfg ForwardConfig) *ForwardResult {
	if !cfg.Enabled || cfg.TargetURL == "" {
		return nil
	}

	targetURL := strings.TrimRight(cfg.TargetURL, "/") + req.Path
	if req.Query != "" {
		targetURL += "?" + req.Query
	}

	result := f.doForward(ctx, req, targetURL, cfg.TimeoutSeconds)

	// Retry on failure
	for attempt := 0; attempt < cfg.RetryCount && result.Error != ""; attempt++ {
		time.Sleep(time.Duration(cfg.RetryDelayMs) * time.Millisecond)
		result = f.doForward(ctx, req, targetURL, cfg.TimeoutSeconds)
	}

	return result
}

// Replay replays a stored webhook to a given URL.
func (f *Forwarder) Replay(ctx context.Context, id string, targetURL string) (*ReplayResult, error) {
	req, ok := f.index.Get(id)
	if !ok {
		return nil, fmt.Errorf("webhook %s not found", id)
	}

	f.publishEvent("webhook.replay.started", map[string]interface{}{
		"id":  id,
		"url": targetURL,
	})

	fwd := f.doForward(ctx, req, targetURL, 30)

	result := &ReplayResult{
		ID:         id,
		URL:        targetURL,
		StatusCode: fwd.StatusCode,
		DurationMs: fwd.DurationMs,
	}

	if fwd.Error != "" {
		result.Success = false
		result.Message = fwd.Error
		f.publishEvent("webhook.replay.failed", map[string]interface{}{
			"id":    id,
			"url":   targetURL,
			"error": fwd.Error,
		})
		return result, nil
	}

	result.Success = true
	result.Message = fmt.Sprintf("replayed to %s — HTTP %d", targetURL, fwd.StatusCode)
	f.publishEvent("webhook.replay.completed", map[string]interface{}{
		"id":          id,
		"url":         targetURL,
		"status_code": fwd.StatusCode,
		"duration_ms": fwd.DurationMs,
	})

	req.State.ReplayCount++
	req.State.LastReplayed = time.Now().UTC()
	if f.store != nil {
		_ = f.store.UpdateState(req)
	}

	return result, nil
}

func (f *Forwarder) doForward(ctx context.Context, req *Request, targetURL string, timeoutSec int) *ForwardResult {
	timeout := time.Duration(timeoutSec) * time.Second
	ctx, cancel := context.WithTimeout(ctx, timeout)
	defer cancel()

	httpReq, err := http.NewRequestWithContext(ctx, req.Method, targetURL, bytes.NewBufferString(req.Body))
	if err != nil {
		return &ForwardResult{URL: targetURL, Error: fmt.Sprintf("build request: %v", err)}
	}

	for k, v := range req.Headers {
		if strings.EqualFold(k, "host") || strings.EqualFold(k, "content-length") {
			continue
		}
		httpReq.Header.Set(k, v)
	}

	start := time.Now()
	resp, err := f.client.Do(httpReq)
	duration := time.Since(start).Milliseconds()

	if err != nil {
		return &ForwardResult{URL: targetURL, DurationMs: duration, Error: fmt.Sprintf("forward: %v", err)}
	}
	defer resp.Body.Close()
	io.Copy(io.Discard, resp.Body)

	return &ForwardResult{
		URL:        targetURL,
		StatusCode: resp.StatusCode,
		DurationMs: duration,
	}
}

func (f *Forwarder) publishEvent(eventType string, payload map[string]interface{}) {
	if f.bus == nil {
		return
	}
	f.bus.Publish(events.Event{
		Type:      eventType,
		Timestamp: time.Now().UTC(),
		Payload:   payload,
	})
}
