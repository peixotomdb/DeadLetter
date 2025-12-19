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

// Saver writes SMTP messages to disk and maintains JSON metadata.
type Saver struct {
	Root string
}

// ErrNotFound indicates we could not locate the requested email metadata/raw file.
var ErrNotFound = errors.New("email not found")

// Metadata represents the JSON we store next to every .eml file.
type Metadata struct {
	ID         string   `json:"id"`
	Path       string   `json:"path"`
	JSONPath   string   `json:"json_path"`
	ReceivedAt string   `json:"received_at"`
	SizeBytes  int      `json:"size_bytes"`
	From       string   `json:"from"`
	To         []string `json:"to"`
	Subject    string   `json:"subject"`
	Date       string   `json:"date"`
}

// Save persists the message and writes a sibling JSON metadata file.
func (s *Saver) Save(msg []byte) (*Metadata, error) {
	root := s.rootDir()
	now := time.Now().UTC()
	dir := filepath.Join(root, now.Format("2006-01-02"))
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return nil, fmt.Errorf("mkdir %s: %w", dir, err)
	}

	id := fmt.Sprintf("%s-%d", now.Format("150405"), now.UnixNano())
	emlPath := filepath.Join(dir, id+".eml")
	if err := os.WriteFile(emlPath, msg, 0o644); err != nil {
		return nil, fmt.Errorf("write %s: %w", emlPath, err)
	}

	meta := &Metadata{
		ID:         id,
		Path:       emlPath,
		JSONPath:   filepath.Join(dir, id+".json"),
		ReceivedAt: now.Format(time.RFC3339Nano),
		SizeBytes:  len(msg),
	}

	headers := parseHeaders(msg)
	meta.From = firstHeader(headers["from"])
	meta.Subject = firstHeader(headers["subject"])
	meta.Date = firstHeader(headers["date"])
	meta.To = parseAddressList(headers["to"])

	if err := meta.writeJSON(); err != nil {
		return meta, err
	}

	return meta, nil
}

// ListMetadata returns every stored JSON metadata entry sorted by ReceivedAt desc.
func (s *Saver) ListMetadata() ([]*Metadata, error) {
	root := s.rootDir()
	if _, err := os.Stat(root); os.IsNotExist(err) {
		return []*Metadata{}, nil
	}

	var metas []*Metadata
	err := filepath.WalkDir(root, func(path string, d fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		if d.IsDir() || !strings.HasSuffix(d.Name(), ".json") {
			return nil
		}
		meta, err := readMetadata(path)
		if err != nil {
			return err
		}
		metas = append(metas, meta)
		return nil
	})
	if err != nil {
		return nil, err
	}

	sort.Slice(metas, func(i, j int) bool {
		ti := parseTime(metas[i].ReceivedAt)
		tj := parseTime(metas[j].ReceivedAt)
		return ti.After(tj)
	})

	return metas, nil
}

// LoadMetadata returns the metadata for a specific ID.
func (s *Saver) LoadMetadata(id string) (*Metadata, error) {
	root := s.rootDir()
	if _, err := os.Stat(root); os.IsNotExist(err) {
		return nil, ErrNotFound
	}

	var found *Metadata
	errFound := errors.New("found")
	err := filepath.WalkDir(root, func(path string, d fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		if d.IsDir() || !strings.HasSuffix(d.Name(), ".json") {
			return nil
		}
		if strings.TrimSuffix(d.Name(), ".json") != id {
			return nil
		}
		meta, err := readMetadata(path)
		if err != nil {
			return err
		}
		found = meta
		return errFound
	})
	if err != nil && !errors.Is(err, errFound) {
		return nil, err
	}
	if found == nil {
		return nil, ErrNotFound
	}
	return found, nil
}

// ReadRaw loads the .eml payload for a given id.
func (s *Saver) ReadRaw(id string) ([]byte, error) {
	meta, err := s.LoadMetadata(id)
	if err != nil {
		return nil, err
	}
	return os.ReadFile(meta.Path)
}

func (s *Saver) rootDir() string {
	if s.Root == "" {
		return "data"
	}
	return s.Root
}

func parseTime(value string) time.Time {
	t, err := time.Parse(time.RFC3339Nano, value)
	if err != nil {
		return time.Time{}
	}
	return t
}

func readMetadata(path string) (*Metadata, error) {
	data, err := os.ReadFile(path)
	if err != nil {
		return nil, fmt.Errorf("read %s: %w", path, err)
	}
	var meta Metadata
	if err := json.Unmarshal(data, &meta); err != nil {
		return nil, fmt.Errorf("parse %s: %w", path, err)
	}
	return &meta, nil
}

func (m *Metadata) writeJSON() error {
	data, err := json.MarshalIndent(m, "", "  ")
	if err != nil {
		return fmt.Errorf("marshal metadata: %w", err)
	}
	if err := os.WriteFile(m.JSONPath, data, 0o644); err != nil {
		return fmt.Errorf("write %s: %w", m.JSONPath, err)
	}
	return nil
}

func parseHeaders(raw []byte) map[string][]string {
	headers := make(map[string][]string)
	reader := bufio.NewReader(bytes.NewReader(raw))
	var currentKey string
	var currentValue strings.Builder

	flush := func() {
		if currentKey == "" {
			return
		}
		headers[currentKey] = append(headers[currentKey], currentValue.String())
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
		sep := strings.Index(line, ":")
		if sep == -1 {
			continue
		}

		currentKey = strings.ToLower(strings.TrimSpace(line[:sep]))
		currentValue.WriteString(strings.TrimSpace(line[sep+1:]))
	}

	return headers
}

func firstHeader(values []string) string {
	if len(values) == 0 {
		return ""
	}
	return values[0]
}

func parseAddressList(values []string) []string {
	var result []string
	for _, v := range values {
		parts := strings.Split(v, ",")
		for _, part := range parts {
			trimmed := strings.TrimSpace(part)
			if trimmed != "" {
				result = append(result, trimmed)
			}
		}
	}
	return result
}
