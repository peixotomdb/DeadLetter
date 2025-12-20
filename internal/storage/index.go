package storage

import "sync"

// Index holds the in-memory view of emails and metrics.
type Index struct {
	mu      sync.RWMutex
	emails  map[string]*Email
	ordered []*Email
	metrics Metrics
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
		emails: make(map[string]*Email, len(emails)),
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
	if email == nil {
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
}

// MetricsSnapshot returns current derived stats.
func (idx *Index) MetricsSnapshot() Metrics {
	idx.mu.RLock()
	defer idx.mu.RUnlock()
	return idx.metrics
}
