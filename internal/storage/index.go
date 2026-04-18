package storage

import (
	"fmt"
	"strings"
	"sync"
	"time"
)

// Index holds the in-memory view of emails and metrics.
type Index struct {
	mu      sync.RWMutex
	emails  map[string]*Email
	ordered []*Email
	metrics Metrics
	derived map[string]DerivedInfo
}

// DerivedInfo exposes metadata derived from runtime analysis.
type DerivedInfo struct {
	Repeated bool `json:"repeated"`
}

// Metrics represent basic derived stats.
type Metrics struct {
	TotalEmails int      `json:"total_emails"`
	TotalBytes  int      `json:"total_bytes"`
	LastIDs     []string `json:"last_ids"`
}

// BuildIndex constructs an index from a list of emails.
func BuildIndex(emails []*Email) *Index {
	idx := &Index{
		emails:  make(map[string]*Email, len(emails)),
		derived: make(map[string]DerivedInfo, len(emails)),
	}
	for _, email := range emails {
		idx.emails[email.Immutable.ID] = email
	}
	idx.ordered = append(idx.ordered, emails...)
	sortEmails(idx.ordered)

	var totalBytes int
	var lastIDs []string
	for _, email := range idx.ordered {
		totalBytes += email.Immutable.SizeBytes
		lastIDs = append(lastIDs, email.Immutable.ID)
	}
	if len(lastIDs) > 20 {
		lastIDs = lastIDs[:20]
	}

	idx.metrics = Metrics{
		TotalEmails: len(emails),
		TotalBytes:  totalBytes,
		LastIDs:     lastIDs,
	}
	idx.recomputeDerivedLocked()
	return idx
}

// List returns a snapshot of emails ordered by ReceivedAt desc.
func (idx *Index) List() []*Email {
	idx.mu.RLock()
	defer idx.mu.RUnlock()
	result := make([]*Email, len(idx.ordered))
	copy(result, idx.ordered)
	return result
}

// Get returns a single email by ID.
func (idx *Index) Get(id string) (*Email, bool) {
	idx.mu.RLock()
	defer idx.mu.RUnlock()
	email, ok := idx.emails[id]
	return email, ok
}

// Add inserts a new email into the index and updates metrics.
func (idx *Index) Add(email *Email) {
	if email == nil || isEmptyEmail(email) {
		return
	}
	idx.mu.Lock()
	defer idx.mu.Unlock()
	idx.emails[email.Immutable.ID] = email
	idx.ordered = append([]*Email{email}, idx.ordered...)

	idx.metrics.TotalEmails++
	idx.metrics.TotalBytes += email.Immutable.SizeBytes
	idx.metrics.LastIDs = append([]string{email.Immutable.ID}, idx.metrics.LastIDs...)
	if len(idx.metrics.LastIDs) > 20 {
		idx.metrics.LastIDs = idx.metrics.LastIDs[:20]
	}
	idx.recomputeDerivedLocked()
}

// MetricsSnapshot returns current derived stats.
func (idx *Index) MetricsSnapshot() Metrics {
	idx.mu.RLock()
	defer idx.mu.RUnlock()
	return idx.metrics
}

// DerivedInfoFor returns derived metadata for a given email.
func (idx *Index) DerivedInfoFor(id string) DerivedInfo {
	idx.mu.RLock()
	defer idx.mu.RUnlock()
	return idx.derived[id]
}

// Remove deletes emails from the index by ID.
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
	var ordered []*Email
	totalBytes := 0
	for _, email := range idx.ordered {
		if _, ok := set[email.Immutable.ID]; ok {
			delete(idx.emails, email.Immutable.ID)
			continue
		}
		ordered = append(ordered, email)
		totalBytes += email.Immutable.SizeBytes
	}
	idx.ordered = ordered
	idx.metrics.TotalEmails = len(ordered)
	idx.metrics.TotalBytes = totalBytes
	idx.metrics.LastIDs = nil
	for _, email := range ordered {
		idx.metrics.LastIDs = append(idx.metrics.LastIDs, email.Immutable.ID)
		if len(idx.metrics.LastIDs) >= 20 {
			break
		}
	}
	idx.recomputeDerivedLocked()
}

// TimelineEvents produces textual observations about recent activity.
func (idx *Index) TimelineEvents() []string {
	idx.mu.RLock()
	defer idx.mu.RUnlock()
	var events []string
	if len(idx.ordered) == 0 {
		return []string{"No emails captured yet."}
	}

	latest := idx.ordered[0]
	events = append(events, fmt.Sprintf("Last email received %s from %s",
		formatDurationSince(latest.Immutable.ReceivedAt),
		emptyFallback(latest.Immutable.Envelope.From, "unknown"),
	))

	window := time.Now().Add(-5 * time.Minute)
	var recentCount int
	var repeatedCount int
	for _, email := range idx.ordered {
		if email.Immutable.ReceivedAt.Before(window) {
			break
		}
		recentCount++
		if info, ok := idx.derived[email.Immutable.ID]; ok && info.Repeated {
			repeatedCount++
		}
	}

	if recentCount == 0 {
		events = append(events, "No emails captured in the last 5 minutes.")
	} else {
		events = append(events, fmt.Sprintf("%d emails captured in the last 5 minutes.", recentCount))
	}

	if repeatedCount > 0 {
		events = append(events, fmt.Sprintf("%d messages flagged as repeated in the last 5 minutes.", repeatedCount))
	}

	return events
}

func (idx *Index) recomputeDerivedLocked() {
	const window = 1 * time.Minute
	now := time.Now()
	signatures := make(map[string][]time.Time)
	idx.derived = make(map[string]DerivedInfo, len(idx.ordered))

	for _, email := range idx.ordered {
		sig := repetitionSignature(email)
		times := signatures[sig]

		// Remove entries outside window
		filtered := times[:0]
		for _, t := range times {
			if now.Sub(t) <= window {
				filtered = append(filtered, t)
			}
		}
		times = filtered

		repeated := len(times) >= 1
		idx.derived[email.Immutable.ID] = DerivedInfo{Repeated: repeated}

		times = append(times, email.Immutable.ReceivedAt)
		signatures[sig] = times
	}
}

func repetitionSignature(email *Email) string {
	from := strings.ToLower(strings.TrimSpace(email.Immutable.Envelope.From))
	subject := strings.ToLower(strings.TrimSpace(email.Immutable.Headers["subject"]))
	return from + "::" + subject
}

func emptyFallback(value, fallback string) string {
	if strings.TrimSpace(value) == "" {
		return fallback
	}
	return value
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
