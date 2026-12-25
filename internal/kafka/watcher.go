package kafka

import (
	"context"
	"log"
	"strings"
	"sync"
	"time"

	"github.com/peixotomdb/deadletter/internal/events"
)

// Watcher monitors all non-internal topics and publishes new messages to the event bus.
type Watcher struct {
	client *Client
	bus    *events.Bus
	logger *log.Logger

	mu      sync.Mutex
	cancels map[string]context.CancelFunc
	stop    context.CancelFunc
}

// NewWatcher builds a Watcher that reads from client and publishes to bus.
func NewWatcher(client *Client, bus *events.Bus, logger *log.Logger) *Watcher {
	return &Watcher{
		client:  client,
		bus:     bus,
		logger:  logger,
		cancels: make(map[string]context.CancelFunc),
	}
}

// Start begins watching topics in the background until ctx is cancelled or
// Stop is called.
func (w *Watcher) Start(ctx context.Context) {
	ctx, w.stop = context.WithCancel(ctx)
	go w.run(ctx)
}

// Stop cancels the background watcher and all per-topic readers.
func (w *Watcher) Stop() {
	if w.stop != nil {
		w.stop()
	}
}

func (w *Watcher) run(ctx context.Context) {
	w.refresh(ctx)

	ticker := time.NewTicker(30 * time.Second)
	defer ticker.Stop()

	for {
		select {
		case <-ctx.Done():
			w.mu.Lock()
			for topic, cancel := range w.cancels {
				cancel()
				delete(w.cancels, topic)
			}
			w.mu.Unlock()
			return
		case <-ticker.C:
			w.refresh(ctx)
		}
	}
}

func (w *Watcher) refresh(ctx context.Context) {
	topics, err := w.client.ListTopics(ctx)
	if err != nil {
		w.logger.Printf("watcher: list topics: %v", err)
		return
	}

	active := make(map[string]struct{}, len(topics))
	for _, t := range topics {
		if strings.HasPrefix(t.Name, "__") {
			continue
		}
		active[t.Name] = struct{}{}

		w.mu.Lock()
		_, already := w.cancels[t.Name]
		w.mu.Unlock()
		if already {
			continue
		}

		tailCtx, cancel := context.WithCancel(ctx)
		w.mu.Lock()
		w.cancels[t.Name] = cancel
		w.mu.Unlock()

		go w.tail(tailCtx, t.Name)
	}

	w.mu.Lock()
	for topic, cancel := range w.cancels {
		if _, ok := active[topic]; !ok {
			cancel()
			delete(w.cancels, topic)
		}
	}
	w.mu.Unlock()
}

func (w *Watcher) tail(ctx context.Context, topic string) {
	ch := w.client.TailMessages(ctx, topic, 0)
	for msg := range ch {
		w.bus.Publish(events.Event{
			Type:      "kafka.message.received",
			Timestamp: time.Now().UTC(),
			Payload: map[string]interface{}{
				"topic":     topic,
				"key":       msg.Key,
				"partition": msg.Partition,
				"offset":    msg.Offset,
			},
		})
	}
}
