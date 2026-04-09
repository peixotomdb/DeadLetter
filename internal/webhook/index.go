package webhook

import (
	"fmt"
	"strings"
	"sync"
	"time"
)

// Metrics holds derived stats for webhook requests.
type Metrics struct {
	TotalRequests int      `json:"total_requests"`
	TotalBytes    int      `json:"total_bytes"`
	LastIDs       []string `json:"last_ids"`
}

// Index holds the in-memory view of captured webhook requests.
type Index struct {
	mu       sync.RWMutex
	requests map[string]*Request
	ordered  []*Request
	metrics  Metrics
}

// BuildIndex constructs an index from a list of requests.
func BuildIndex(requests []*Request) *Index {
	idx := &Index{
		requests: make(map[string]*Request, len(requests)),
	}
	for _, req := range requests {
		idx.requests[req.ID] = req
	}
	idx.ordered = append(idx.ordered, requests...)
	sortRequests(idx.ordered)

	var totalBytes int
	var lastIDs []string
	for _, req := range idx.ordered {
		totalBytes += req.BodySizeBytes
		lastIDs = append(lastIDs, req.ID)
	}
	if len(lastIDs) > 20 {
		lastIDs = lastIDs[:20]
	}

	idx.metrics = Metrics{
		TotalRequests: len(requests),
		TotalBytes:    totalBytes,
		LastIDs:       lastIDs,
	}
	return idx
}

// List returns a snapshot of requests ordered by ReceivedAt desc.
func (idx *Index) List() []*Request {
	idx.mu.RLock()
	defer idx.mu.RUnlock()
	result := make([]*Request, len(idx.ordered))
	copy(result, idx.ordered)
	return result
}

// Get returns a single webhook request by ID.
func (idx *Index) Get(id string) (*Request, bool) {
	idx.mu.RLock()
	defer idx.mu.RUnlock()
	req, ok := idx.requests[id]
	return req, ok
}

// Add inserts a new request into the index and updates metrics.
func (idx *Index) Add(req *Request) {
	if req == nil {
		return
	}
	idx.mu.Lock()
	defer idx.mu.Unlock()
	idx.requests[req.ID] = req
	idx.ordered = append([]*Request{req}, idx.ordered...)

	idx.metrics.TotalRequests++
	idx.metrics.TotalBytes += req.BodySizeBytes
	idx.metrics.LastIDs = append([]string{req.ID}, idx.metrics.LastIDs...)
	if len(idx.metrics.LastIDs) > 20 {
		idx.metrics.LastIDs = idx.metrics.LastIDs[:20]
	}
}

// Reset clears all entries from the index.
func (idx *Index) Reset() {
	idx.mu.Lock()
	defer idx.mu.Unlock()
	idx.requests = make(map[string]*Request)
	idx.ordered = nil
	idx.metrics = Metrics{}
}

// Remove deletes requests from the index by ID.
func (idx *Index) Remove(ids []string) {
	if idx == nil || len(ids) == 0 {
		return
	}
	idx.mu.Lock()
	defer idx.mu.Unlock()
	set := make(map[string]struct{}, len(ids))
	for _, id := range ids {
		if id != "" {
			set[id] = struct{}{}
		}
	}
	var ordered []*Request
	totalBytes := 0
	for _, req := range idx.ordered {
		if _, ok := set[req.ID]; ok {
			delete(idx.requests, req.ID)
			continue
		}
		ordered = append(ordered, req)
		totalBytes += req.BodySizeBytes
	}
	idx.ordered = ordered
	idx.metrics.TotalRequests = len(ordered)
	idx.metrics.TotalBytes = totalBytes
	idx.metrics.LastIDs = nil
	for _, req := range ordered {
		idx.metrics.LastIDs = append(idx.metrics.LastIDs, req.ID)
		if len(idx.metrics.LastIDs) >= 20 {
			break
		}
	}
}

// MetricsSnapshot returns current derived stats.
func (idx *Index) MetricsSnapshot() Metrics {
	idx.mu.RLock()
	defer idx.mu.RUnlock()
	return idx.metrics
}

// TimelineEvents produces textual observations about recent webhook activity.
func (idx *Index) TimelineEvents() []string {
	idx.mu.RLock()
	defer idx.mu.RUnlock()
	var events []string
	if len(idx.ordered) == 0 {
		return []string{"No webhooks captured yet."}
	}

	latest := idx.ordered[0]
	events = append(events, fmt.Sprintf("Last webhook received %s — %s %s",
		formatDurationSince(latest.ReceivedAt),
		latest.Method,
		latest.Path,
	))

	window := time.Now().Add(-5 * time.Minute)
	var recentCount int
	methods := map[string]int{}
	for _, req := range idx.ordered {
		if req.ReceivedAt.Before(window) {
			break
		}
		recentCount++
		methods[req.Method]++
	}

	if recentCount == 0 {
		events = append(events, "No webhooks captured in the last 5 minutes.")
	} else {
		var parts []string
		for method, count := range methods {
			parts = append(parts, fmt.Sprintf("%d %s", count, method))
		}
		events = append(events, fmt.Sprintf("%d webhooks in the last 5 minutes (%s).", recentCount, strings.Join(parts, ", ")))
	}

	return events
}

func formatDurationSince(t time.Time) string {
	dur := time.Since(t)
	if dur < time.Minute {
		return "just now"
	}
	minutes := int(dur.Minutes())
	if minutes < 60 {
		return fmt.Sprintf("%d minutes ago", minutes)
	}
	hours := int(dur.Hours())
	return fmt.Sprintf("%d hours ago", hours)
}
