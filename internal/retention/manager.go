package retention

import (
	"context"
	"fmt"
	"log"
	"time"

	"github.com/peixotomdb/deadletter/internal/config"
	"github.com/peixotomdb/deadletter/internal/events"
	"github.com/peixotomdb/deadletter/internal/storage"
)

// Manager runs retention cleanups according to the configured policy.
type Manager struct {
	saver  *storage.Saver
	index  *storage.Index
	config *config.Store
	events *events.Bus
	logger *log.Logger
}

// Options describes dependencies for the retention manager.
type Options struct {
	Saver  *storage.Saver
	Index  *storage.Index
	Config *config.Store
	Events *events.Bus
	Logger *log.Logger
}

// NewManager builds a retention manager.
func NewManager(opts Options) *Manager {
	logger := opts.Logger
	if logger == nil {
		logger = log.Default()
	}
	return &Manager{
		saver:  opts.Saver,
		index:  opts.Index,
		config: opts.Config,
		events: opts.Events,
		logger: logger,
	}
}

// Run executes a cleanup once and returns a summary.
func (m *Manager) Run(ctx context.Context) (*storage.CleanupSummary, error) {
	if m.saver == nil || m.config == nil {
		return nil, fmt.Errorf("retention manager not configured")
	}
	retention := m.config.Retention()
	if retention.Minutes <= 0 {
		retention = config.DefaultRetentionConfig()
	}
	cutoff := time.Now().UTC().Add(-time.Duration(retention.Minutes) * time.Minute)
	summary, err := m.saver.CleanupOlderThan(cutoff)
	if err != nil {
		return nil, err
	}
	if summary == nil {
		summary = &storage.CleanupSummary{}
	}
	if m.index != nil && summary.Count > 0 {
		m.index.Remove(summary.DeletedIDs)
	}
	if summary.Count > 0 {
		m.logger.Printf("[deadletter] retention cleanup removed %d emails (%.2f KB freed)", summary.Count, float64(summary.FreedBytes)/1024)
	} else {
		m.logger.Printf("[deadletter] retention cleanup finished: nothing to remove")
	}
	m.publishEvent(retention.Minutes, summary)
	return summary, nil
}

// Start runs the cleanup periodically until the context is cancelled.
func (m *Manager) Start(ctx context.Context, interval time.Duration) {
	if interval <= 0 {
		interval = time.Hour
	}
	ticker := time.NewTicker(interval)
	go func() {
		defer ticker.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case <-ticker.C:
				if _, err := m.Run(ctx); err != nil {
					m.logger.Printf("[deadletter] retention cleanup failed: %v", err)
				}
			}
		}
	}()
}

func (m *Manager) publishEvent(minutes int, summary *storage.CleanupSummary) {
	if m.events == nil {
		return
	}
	payload := map[string]interface{}{
		"retention_minutes": minutes,
		"deleted":           summary.Count,
		"freed_bytes":       summary.FreedBytes,
		"ids":               summary.DeletedIDs,
	}
	m.events.Publish(events.Event{
		Type:      "retention.cleanup",
		Timestamp: time.Now().UTC(),
		Payload:   payload,
	})
}
