// Package webhook implements the webhook inbox: the catch-all capture store,
// an in-memory index for listing and search, an optional forwarder that
// replays requests to an upstream, and Standard Webhooks signature
// verification.
package webhook

import (
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"time"
)

// Request is the canonical representation of a captured webhook.
type Request struct {
	ID            string              `json:"id"`
	ReceivedAt    time.Time           `json:"received_at"`
	Method        string              `json:"method"`
	Path          string              `json:"path"`
	Query         string              `json:"query,omitempty"`
	Headers       map[string]string   `json:"headers"`
	ContentType   string              `json:"content_type"`
	Body          string              `json:"body"`
	BodySizeBytes int                 `json:"body_size_bytes"`
	RemoteAddr    string              `json:"remote_addr"`
	UserAgent     string              `json:"user_agent"`
	State         RequestState        `json:"state"`
	ForwardResult *ForwardResult      `json:"forward_result,omitempty"`
	Verification  *VerificationResult `json:"verification,omitempty"`
}

// VerificationResult holds the outcome of Standard Webhooks signature verification.
type VerificationResult struct {
	Valid     bool   `json:"valid"`
	Error     string `json:"error,omitempty"`
	WebhookID string `json:"webhook_id,omitempty"`
	Timestamp int64  `json:"timestamp,omitempty"`
}

// RequestState holds mutable state for a webhook request.
type RequestState struct {
	IndexedAt    time.Time `json:"indexed_at"`
	ReplayCount  int       `json:"replay_count"`
	LastReplayed time.Time `json:"last_replayed,omitempty"`
}

// ForwardResult captures the outcome of forwarding a webhook.
type ForwardResult struct {
	URL        string `json:"url"`
	StatusCode int    `json:"status_code"`
	DurationMs int64  `json:"duration_ms"`
	Error      string `json:"error,omitempty"`
}

// Store persists webhook requests to the filesystem.
type Store struct {
	Root string
}

// Save writes a webhook request to disk.
func (s *Store) Save(req *Request) error {
	now := req.ReceivedAt
	dir := filepath.Join(s.rootDir(), now.Format("2006-01-02"))
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return fmt.Errorf("mkdir %s: %w", dir, err)
	}

	path := filepath.Join(dir, req.ID+".json")
	data, err := json.MarshalIndent(req, "", "  ")
	if err != nil {
		return fmt.Errorf("marshal webhook: %w", err)
	}

	if err := os.WriteFile(path, data, 0o644); err != nil {
		return fmt.Errorf("write webhook: %w", err)
	}

	return nil
}

// List loads all stored webhook requests (newest first).
func (s *Store) List() ([]*Request, error) {
	root := s.rootDir()
	var requests []*Request

	err := filepath.WalkDir(root, func(path string, d fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		if d.IsDir() || filepath.Ext(path) != ".json" {
			return nil
		}
		req, loadErr := s.loadRequest(path)
		if loadErr != nil {
			return loadErr
		}
		requests = append(requests, req)
		return nil
	})

	if err != nil && !errors.Is(err, os.ErrNotExist) {
		return nil, err
	}

	sortRequests(requests)
	return requests, nil
}

// Load returns a single webhook request by ID.
func (s *Store) Load(id string) (*Request, error) {
	root := s.rootDir()
	var result *Request
	var errFound = errors.New("found")

	walkErr := filepath.WalkDir(root, func(path string, d fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		if d.IsDir() || filepath.Ext(path) != ".json" {
			return nil
		}
		if strings.TrimSuffix(d.Name(), ".json") != id {
			return nil
		}
		req, loadErr := s.loadRequest(path)
		if loadErr != nil {
			return loadErr
		}
		result = req
		return errFound
	})

	if walkErr != nil && !errors.Is(walkErr, errFound) {
		return nil, walkErr
	}
	if result == nil {
		return nil, fmt.Errorf("webhook %s not found", id)
	}
	return result, nil
}

// UpdateState persists the mutable state for an existing webhook.
func (s *Store) UpdateState(req *Request) error {
	return s.Save(req)
}

// CleanupOlderThan removes webhook requests captured before the cutoff.
func (s *Store) CleanupOlderThan(cutoff time.Time) (int, error) {
	root := s.rootDir()
	var count int

	err := filepath.WalkDir(root, func(path string, d fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		if d.IsDir() || filepath.Ext(path) != ".json" {
			return nil
		}
		req, loadErr := s.loadRequest(path)
		if loadErr != nil {
			return loadErr
		}
		if !req.ReceivedAt.Before(cutoff) {
			return nil
		}
		if err := os.Remove(path); err != nil && !errors.Is(err, os.ErrNotExist) {
			return fmt.Errorf("remove webhook: %w", err)
		}
		count++
		return nil
	})

	if err != nil && !errors.Is(err, os.ErrNotExist) {
		return 0, err
	}
	return count, nil
}

// CleanupAll removes all webhook requests.
func (s *Store) CleanupAll() (int, error) {
	return s.CleanupOlderThan(time.Now().Add(time.Hour))
}

func (s *Store) loadRequest(path string) (*Request, error) {
	data, err := os.ReadFile(path)
	if err != nil {
		return nil, err
	}
	var req Request
	if err := json.Unmarshal(data, &req); err != nil {
		return nil, err
	}
	return &req, nil
}

func (s *Store) rootDir() string {
	if s.Root == "" {
		return "data/webhooks"
	}
	return s.Root
}

func sortRequests(requests []*Request) {
	sort.Slice(requests, func(i, j int) bool {
		return requests[i].ReceivedAt.After(requests[j].ReceivedAt)
	})
}
