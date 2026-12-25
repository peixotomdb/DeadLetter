package storage

import (
	"os"
	"path/filepath"
	"testing"
	"time"
)

// The webhook inbox stores its own JSON files under <data>/webhooks. The email
// loader must leave that directory alone: before this test existed, every
// restart deleted all captured webhooks because their files looked like empty
// email sidecars.
func TestListSkipsWebhookDirectory(t *testing.T) {
	root := t.TempDir()
	whDir := filepath.Join(root, "webhooks", "2026-12-25")
	if err := os.MkdirAll(whDir, 0o755); err != nil {
		t.Fatal(err)
	}
	whFile := filepath.Join(whDir, "wh-1.json")
	if err := os.WriteFile(whFile, []byte(`{"id":"wh-1","method":"POST","path":"/x"}`), 0o644); err != nil {
		t.Fatal(err)
	}

	s := &Saver{Root: root}
	emails, err := s.List()
	if err != nil {
		t.Fatalf("List: %v", err)
	}
	if len(emails) != 0 {
		t.Fatalf("expected no emails, got %d", len(emails))
	}
	if _, err := os.Stat(whFile); err != nil {
		t.Fatalf("webhook file must survive an email List: %v", err)
	}

	summary, err := s.CleanupOlderThan(futureCutoff())
	if err != nil {
		t.Fatalf("CleanupOlderThan: %v", err)
	}
	_ = summary
	if _, err := os.Stat(whFile); err != nil {
		t.Fatalf("webhook file must survive an email cleanup: %v", err)
	}
}

func futureCutoff() time.Time { return time.Now().Add(24 * time.Hour) }
