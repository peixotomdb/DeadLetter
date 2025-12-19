package storage

import (
	"fmt"
	"os"
	"path/filepath"
	"time"
)

// Saver writes SMTP messages to the filesystem.
type Saver struct {
	Root string
}

// Save persists a message under Root/YYYY-MM-DD/<time>-<milis>.eml.
func (s *Saver) Save(msg []byte) (string, error) {
	root := s.Root
	if root == "" {
		root = "data"
	}

	now := time.Now()
	dir := filepath.Join(root, now.Format("2006-01-02"))
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return "", fmt.Errorf("mkdir %s: %w", dir, err)
	}

	filename := fmt.Sprintf("%s-%d.eml", now.Format("150405"), now.UnixMilli())
	path := filepath.Join(dir, filename)

	if err := os.WriteFile(path, msg, 0o644); err != nil {
		return "", fmt.Errorf("write %s: %w", path, err)
	}

	return path, nil
}
