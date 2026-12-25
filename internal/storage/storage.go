// Package storage is the persistence layer for captured emails. Every message
// is written as an immutable raw .eml file plus a mutable JSON state sidecar
// under a per-day directory. The in-memory Index is rebuilt from disk on
// startup and serves listings, lookups and metrics.
package storage

import (
	"bufio"
	"bytes"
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

// Email is the canonical logical representation of a captured message.
type Email struct {
	Immutable ImmutableMetadata `json:"immutable"`
	State     EmailState        `json:"state"`
	Parsed    ParsedEmail       `json:"parsed"`
}

// ImmutableMetadata never changes after creation.
type ImmutableMetadata struct {
	ID         string            `json:"id"`
	ReceivedAt time.Time         `json:"received_at"`
	SizeBytes  int               `json:"size_bytes"`
	Envelope   EnvelopeMetadata  `json:"envelope"`
	Headers    map[string]string `json:"headers"`
	Paths      FilePaths         `json:"paths"`
}

// EnvelopeMetadata holds SMTP envelope information.
type EnvelopeMetadata struct {
	From string   `json:"from"`
	To   []string `json:"to"`
}

// FilePaths stores disk locations for raw/state artifacts.
type FilePaths struct {
	RawPath   string `json:"raw"`
	StatePath string `json:"state"`
}

// EmailState is the mutable portion (replay history, flags, etc.).
type EmailState struct {
	IndexedAt    time.Time `json:"indexed_at"`
	LastReplayed time.Time `json:"last_replayed"`
	ReplayCount  int       `json:"replay_count"`
	Flags        []string  `json:"flags"`
}

// ParsedEmail captures MIME parsing output.
type ParsedEmail struct {
	Headers map[string][]string `json:"headers"`
	Bodies  []EmailBody         `json:"bodies"`
	Errors  []string            `json:"errors,omitempty"`
}

// EmailBody describes a decoded MIME body.
type EmailBody struct {
	ContentType string `json:"content_type"`
	Charset     string `json:"charset,omitempty"`
	Content     string `json:"content"`
	SizeBytes   int    `json:"size_bytes"`
	Sanitized   bool   `json:"sanitized,omitempty"`
	Error       string `json:"error,omitempty"`
}

// CleanupSummary describes the result of a retention cleanup.
type CleanupSummary struct {
	DeletedIDs []string `json:"deleted_ids"`
	Count      int      `json:"count"`
	FreedBytes int64    `json:"freed_bytes"`
}

// Saver persists emails to the filesystem.
type Saver struct {
	Root string
}

// Save writes the raw payload and JSON state, returning the logical Email.
func (s *Saver) Save(raw []byte) (*Email, error) {
	now := time.Now().UTC()
	dir := filepath.Join(s.rootDir(), now.Format("2006-01-02"))
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return nil, fmt.Errorf("mkdir %s: %w", dir, err)
	}

	id := fmt.Sprintf("%s-%d", now.Format("150405"), now.UnixNano())
	rawPath := filepath.Join(dir, id+".eml")
	statePath := filepath.Join(dir, id+".json")

	if err := os.WriteFile(rawPath, raw, 0o644); err != nil {
		return nil, fmt.Errorf("write raw: %w", err)
	}

	parsed, parseErr := parseMIMEEmail(raw)
	if parseErr != nil {
		parsed.Errors = append(parsed.Errors, parseErr.Error())
	}
	headers := buildImmutableHeaders(parsed)
	env := extractEnvelope(parsed.Headers, raw)
	email := &Email{
		Immutable: ImmutableMetadata{
			ID:         id,
			ReceivedAt: now,
			SizeBytes:  len(raw),
			Envelope:   env,
			Headers:    headers,
			Paths: FilePaths{
				RawPath:   rawPath,
				StatePath: statePath,
			},
		},
		State: EmailState{
			IndexedAt: now,
			Flags:     []string{},
		},
	}

	email.Parsed = parsed

	if err := s.writeEmail(email); err != nil {
		return nil, err
	}

	return email, nil
}

// List loads every stored email (sorted newest first).
func (s *Saver) List() ([]*Email, error) {
	root := s.rootDir()
	var emails []*Email

	err := filepath.WalkDir(root, func(path string, d fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		if d.IsDir() {
			if isForeignDir(root, path) {
				return fs.SkipDir
			}
			return nil
		}
		if filepath.Ext(path) != ".json" {
			return nil
		}
		email, loadErr := s.loadEmail(path)
		if loadErr != nil {
			return loadErr
		}
		if isEmptyEmail(email) {
			// Corrupt/empty state file — delete it so it never appears again.
			_ = os.Remove(path)
			if raw := email.Immutable.Paths.RawPath; raw != "" {
				_ = os.Remove(raw)
			}
			return nil
		}
		emails = append(emails, email)
		return nil
	})

	if err != nil && !errors.Is(err, os.ErrNotExist) {
		return nil, err
	}

	sortEmails(emails)
	return emails, nil
}

// isForeignDir reports whether a directory directly under the data root
// belongs to another store and must not be walked as email storage. The
// webhook inbox keeps its own JSON files under data/webhooks; treating those as
// email sidecars would mark them empty and delete them on every start.
func isForeignDir(root, path string) bool {
	rel, err := filepath.Rel(root, path)
	if err != nil || rel == "." {
		return false
	}
	switch rel {
	case "webhooks":
		return true
	}
	return false
}

// isEmptyEmail reports whether a loaded record is missing the core envelope
// fields — typically the result of a partial write or a crashed save.
func isEmptyEmail(email *Email) bool {
	if email == nil {
		return true
	}
	im := email.Immutable
	return im.ID == "" && im.ReceivedAt.IsZero() && im.Envelope.From == "" && len(im.Envelope.To) == 0
}

// Load returns a single email by ID.
func (s *Saver) Load(id string) (*Email, error) {
	root := s.rootDir()
	var result *Email
	var errFound = errors.New("found")

	walkErr := filepath.WalkDir(root, func(path string, d fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		if d.IsDir() {
			if isForeignDir(root, path) {
				return fs.SkipDir
			}
			return nil
		}
		if filepath.Ext(path) != ".json" {
			return nil
		}
		if strings.TrimSuffix(d.Name(), ".json") != id {
			return nil
		}
		email, loadErr := s.loadEmail(path)
		if loadErr != nil {
			return loadErr
		}
		result = email
		return errFound
	})

	if walkErr != nil && !errors.Is(walkErr, errFound) {
		return nil, walkErr
	}

	if result == nil {
		return nil, fmt.Errorf("email %s not found", id)
	}

	return result, nil
}

// UpdateState persists the mutable state for an existing email.
func (s *Saver) UpdateState(email *Email) error {
	return s.writeEmail(email)
}

func (s *Saver) loadEmail(path string) (*Email, error) {
	data, err := os.ReadFile(path)
	if err != nil {
		return nil, err
	}
	var email Email
	if err := json.Unmarshal(data, &email); err != nil {
		return nil, err
	}
	if len(email.Parsed.Bodies) == 0 || needsHTMLDocumentUpgrade(email.Parsed.Bodies) || needsInlineImageUpgrade(email.Parsed.Bodies) {
		raw, readErr := os.ReadFile(email.Immutable.Paths.RawPath)
		if readErr == nil {
			parsed, parseErr := parseMIMEEmail(raw)
			if parseErr != nil {
				parsed.Errors = append(parsed.Errors, parseErr.Error())
			}
			email.Parsed = parsed
			_ = s.writeEmail(&email)
		}
	}
	return &email, nil
}

func needsHTMLDocumentUpgrade(bodies []EmailBody) bool {
	for _, body := range bodies {
		if !strings.Contains(strings.ToLower(body.ContentType), "text/html") {
			continue
		}
		content := strings.ToLower(body.Content)
		if body.Content != "" && !strings.Contains(content, "<html") {
			return true
		}
	}
	return false
}

func needsInlineImageUpgrade(bodies []EmailBody) bool {
	for _, body := range bodies {
		if !strings.Contains(strings.ToLower(body.ContentType), "text/html") {
			continue
		}
		content := strings.ToLower(body.Content)
		if strings.Contains(content, "<img") && !strings.Contains(content, "src=") {
			return true
		}
	}
	return false
}

func (s *Saver) writeEmail(email *Email) error {
	data, err := json.MarshalIndent(email, "", "  ")
	if err != nil {
		return err
	}
	return os.WriteFile(email.Immutable.Paths.StatePath, data, 0o644)
}

func (s *Saver) rootDir() string {
	if s.Root == "" {
		return "data"
	}
	return s.Root
}

func parseHeaders(raw []byte) (map[string]string, EnvelopeMetadata) {
	headers := map[string]string{}
	env := EnvelopeMetadata{}
	reader := bufio.NewReader(bytes.NewReader(raw))
	var currentKey string
	var currentValue strings.Builder

	flush := func() {
		if currentKey == "" {
			return
		}
		headers[currentKey] = currentValue.String()
		currentKey = ""
		currentValue.Reset()
	}

	for {
		line, err := reader.ReadString('\n')
		if err != nil && len(line) == 0 {
			flush()
			break
		}

		line = strings.TrimRight(line, "\r\n")
		if line == "" {
			flush()
			break
		}

		if (strings.HasPrefix(line, " ") || strings.HasPrefix(line, "\t")) && currentKey != "" {
			currentValue.WriteByte(' ')
			currentValue.WriteString(strings.TrimSpace(line))
			continue
		}

		flush()
		parts := strings.SplitN(line, ":", 2)
		if len(parts) != 2 {
			continue
		}

		key := strings.ToLower(strings.TrimSpace(parts[0]))
		value := strings.TrimSpace(parts[1])
		currentKey = key
		currentValue.WriteString(value)

		switch key {
		case "from":
			env.From = value
		case "to":
			env.To = append(env.To, splitAddresses(value)...)
		}
	}

	// normalize headers we care about
	normalized := map[string]string{
		"subject": headers["subject"],
		"date":    headers["date"],
	}

	return normalized, env
}

// CleanupOlderThan removes emails captured before the cutoff.
func (s *Saver) CleanupOlderThan(cutoff time.Time) (*CleanupSummary, error) {
	summary := &CleanupSummary{
		DeletedIDs: []string{},
	}
	root := s.rootDir()

	err := filepath.WalkDir(root, func(path string, d fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		if d.IsDir() {
			if isForeignDir(root, path) {
				return fs.SkipDir
			}
			return nil
		}
		if filepath.Ext(path) != ".json" {
			return nil
		}

		email, loadErr := s.loadEmail(path)
		if loadErr != nil {
			return loadErr
		}
		if !email.Immutable.ReceivedAt.Before(cutoff) {
			return nil
		}

		var stateSize int64
		if info, statErr := os.Stat(email.Immutable.Paths.StatePath); statErr == nil {
			stateSize = info.Size()
		}
		rawSize := int64(email.Immutable.SizeBytes)
		if info, statErr := os.Stat(email.Immutable.Paths.RawPath); statErr == nil {
			rawSize = info.Size()
		}

		if err := os.Remove(email.Immutable.Paths.StatePath); err != nil && !errors.Is(err, os.ErrNotExist) {
			return fmt.Errorf("remove state file: %w", err)
		}
		if err := os.Remove(email.Immutable.Paths.RawPath); err != nil && !errors.Is(err, os.ErrNotExist) {
			return fmt.Errorf("remove raw file: %w", err)
		}
		summary.Count++
		summary.DeletedIDs = append(summary.DeletedIDs, email.Immutable.ID)
		summary.FreedBytes += rawSize + stateSize
		return nil
	})

	if err != nil && !errors.Is(err, os.ErrNotExist) {
		return nil, err
	}

	return summary, nil
}

func splitAddresses(value string) []string {
	parts := strings.Split(value, ",")
	var result []string
	for _, part := range parts {
		trimmed := strings.TrimSpace(part)
		if trimmed != "" {
			result = append(result, trimmed)
		}
	}
	return result
}

func sortEmails(emails []*Email) {
	sort.Slice(emails, func(i, j int) bool {
		return emails[i].Immutable.ReceivedAt.After(emails[j].Immutable.ReceivedAt)
	})
}
