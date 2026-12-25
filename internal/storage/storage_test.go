package storage

import (
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func sampleMessage(from, to, subject, body string) []byte {
	return crlf(
		"From: "+from,
		"To: "+to,
		"Subject: "+subject,
		"Content-Type: text/plain; charset=utf-8",
		"",
		body,
	)
}

// saveN saves count messages, sleeping briefly between them so ReceivedAt
// values are strictly increasing and ordering assertions are deterministic.
func saveN(t *testing.T, saver *Saver, count int) []*Email {
	t.Helper()
	emails := make([]*Email, 0, count)
	for i := 0; i < count; i++ {
		email, err := saver.Save(sampleMessage("a@b.test", "c@d.test", "msg", "body"))
		if err != nil {
			t.Fatalf("save %d: %v", i, err)
		}
		emails = append(emails, email)
		time.Sleep(2 * time.Millisecond)
	}
	return emails
}

func TestSaverSaveWritesRawAndSidecar(t *testing.T) {
	root := t.TempDir()
	saver := &Saver{Root: root}

	raw := sampleMessage("Alice <alice@example.test>", "bob@example.test, carol@example.test", "Hello there", "hi")
	email, err := saver.Save(raw)
	if err != nil {
		t.Fatalf("Save: %v", err)
	}

	if email.Immutable.ID == "" {
		t.Fatalf("expected an id")
	}
	if email.Immutable.SizeBytes != len(raw) {
		t.Errorf("size = %d, want %d", email.Immutable.SizeBytes, len(raw))
	}
	if email.Immutable.Envelope.From != "Alice <alice@example.test>" {
		t.Errorf("from = %q", email.Immutable.Envelope.From)
	}
	if got := email.Immutable.Envelope.To; len(got) != 1 || got[0] != "bob@example.test, carol@example.test" {
		t.Errorf("to = %v", got)
	}
	if email.Immutable.Headers["subject"] != "Hello there" {
		t.Errorf("subject = %q", email.Immutable.Headers["subject"])
	}
	if email.State.Flags == nil {
		t.Errorf("flags should be an empty slice, not nil")
	}

	// Files live under a per-day directory named after ReceivedAt.
	day := email.Immutable.ReceivedAt.Format("2006-01-02")
	wantDir := filepath.Join(root, day)
	rawPath := email.Immutable.Paths.RawPath
	statePath := email.Immutable.Paths.StatePath
	if filepath.Dir(rawPath) != wantDir || filepath.Dir(statePath) != wantDir {
		t.Fatalf("files not under per-day dir %s: raw=%s state=%s", wantDir, rawPath, statePath)
	}
	if filepath.Base(rawPath) != email.Immutable.ID+".eml" {
		t.Errorf("raw file name = %s", filepath.Base(rawPath))
	}
	if filepath.Base(statePath) != email.Immutable.ID+".json" {
		t.Errorf("state file name = %s", filepath.Base(statePath))
	}

	gotRaw, err := os.ReadFile(rawPath)
	if err != nil {
		t.Fatalf("read raw: %v", err)
	}
	if string(gotRaw) != string(raw) {
		t.Errorf("raw file content differs from input")
	}

	stateBytes, err := os.ReadFile(statePath)
	if err != nil {
		t.Fatalf("read state: %v", err)
	}
	var onDisk Email
	if err := json.Unmarshal(stateBytes, &onDisk); err != nil {
		t.Fatalf("state file is not valid JSON: %v", err)
	}
	if onDisk.Immutable.ID != email.Immutable.ID {
		t.Errorf("sidecar id = %q, want %q", onDisk.Immutable.ID, email.Immutable.ID)
	}
	if len(onDisk.Parsed.Bodies) != 1 || strings.TrimSpace(onDisk.Parsed.Bodies[0].Content) != "hi" {
		t.Errorf("sidecar parsed bodies = %+v", onDisk.Parsed.Bodies)
	}
}

func TestSaverSaveKeepsUnparsableMessage(t *testing.T) {
	saver := &Saver{Root: t.TempDir()}
	email, err := saver.Save([]byte("this is not an email at all"))
	if err != nil {
		t.Fatalf("Save should still persist garbage input: %v", err)
	}
	if len(email.Parsed.Errors) == 0 {
		t.Errorf("expected a parse error to be recorded")
	}
	if _, err := os.Stat(email.Immutable.Paths.RawPath); err != nil {
		t.Errorf("raw file missing: %v", err)
	}
}

func TestSaverListLoadAndOrdering(t *testing.T) {
	saver := &Saver{Root: t.TempDir()}
	saved := saveN(t, saver, 3)

	listed, err := saver.List()
	if err != nil {
		t.Fatalf("List: %v", err)
	}
	if len(listed) != 3 {
		t.Fatalf("listed %d emails, want 3", len(listed))
	}
	// Newest first.
	for i := 0; i < 3; i++ {
		want := saved[2-i].Immutable.ID
		if listed[i].Immutable.ID != want {
			t.Errorf("listed[%d] = %s, want %s", i, listed[i].Immutable.ID, want)
		}
	}

	loaded, err := saver.Load(saved[1].Immutable.ID)
	if err != nil {
		t.Fatalf("Load: %v", err)
	}
	if loaded.Immutable.ID != saved[1].Immutable.ID {
		t.Errorf("Load returned %s", loaded.Immutable.ID)
	}

	if _, err := saver.Load("does-not-exist"); err == nil {
		t.Errorf("Load of unknown id should fail")
	}
}

func TestSaverListOnMissingRootIsEmpty(t *testing.T) {
	saver := &Saver{Root: filepath.Join(t.TempDir(), "never-created")}
	listed, err := saver.List()
	if err != nil {
		t.Fatalf("List on missing root: %v", err)
	}
	if len(listed) != 0 {
		t.Fatalf("expected no emails, got %d", len(listed))
	}
}

func TestSaverListDropsEmptyStateFiles(t *testing.T) {
	root := t.TempDir()
	saver := &Saver{Root: root}
	saveN(t, saver, 1)

	// A sidecar with no identifying fields is the leftover of a crashed save.
	day := filepath.Join(root, time.Now().UTC().Format("2006-01-02"))
	corrupt := filepath.Join(day, "corrupt.json")
	if err := os.WriteFile(corrupt, []byte("{}"), 0o644); err != nil {
		t.Fatalf("write corrupt sidecar: %v", err)
	}

	listed, err := saver.List()
	if err != nil {
		t.Fatalf("List: %v", err)
	}
	if len(listed) != 1 {
		t.Fatalf("listed %d emails, want 1", len(listed))
	}
	if _, err := os.Stat(corrupt); !os.IsNotExist(err) {
		t.Errorf("corrupt sidecar should have been removed, stat err = %v", err)
	}
}

func TestSaverUpdateStatePersists(t *testing.T) {
	saver := &Saver{Root: t.TempDir()}
	email := saveN(t, saver, 1)[0]

	email.State.ReplayCount = 3
	email.State.Flags = append(email.State.Flags, "starred")
	if err := saver.UpdateState(email); err != nil {
		t.Fatalf("UpdateState: %v", err)
	}

	reloaded, err := saver.Load(email.Immutable.ID)
	if err != nil {
		t.Fatalf("Load: %v", err)
	}
	if reloaded.State.ReplayCount != 3 || len(reloaded.State.Flags) != 1 {
		t.Errorf("state not persisted: %+v", reloaded.State)
	}
}

func TestSaverCleanupOlderThan(t *testing.T) {
	saver := &Saver{Root: t.TempDir()}
	emails := saveN(t, saver, 2)

	// Backdate the first email by rewriting its sidecar.
	old := emails[0]
	old.Immutable.ReceivedAt = time.Now().UTC().Add(-48 * time.Hour)
	if err := saver.UpdateState(old); err != nil {
		t.Fatalf("UpdateState: %v", err)
	}

	summary, err := saver.CleanupOlderThan(time.Now().UTC().Add(-24 * time.Hour))
	if err != nil {
		t.Fatalf("CleanupOlderThan: %v", err)
	}
	if summary.Count != 1 || len(summary.DeletedIDs) != 1 || summary.DeletedIDs[0] != old.Immutable.ID {
		t.Fatalf("summary = %+v", summary)
	}
	if summary.FreedBytes <= 0 {
		t.Errorf("freed bytes should be positive")
	}
	for _, path := range []string{old.Immutable.Paths.RawPath, old.Immutable.Paths.StatePath} {
		if _, err := os.Stat(path); !os.IsNotExist(err) {
			t.Errorf("%s should be gone, stat err = %v", path, err)
		}
	}

	remaining, err := saver.List()
	if err != nil {
		t.Fatalf("List: %v", err)
	}
	if len(remaining) != 1 || remaining[0].Immutable.ID != emails[1].Immutable.ID {
		t.Errorf("remaining = %v", remaining)
	}

	// Nothing else is older than the cutoff.
	again, err := saver.CleanupOlderThan(time.Now().UTC().Add(-24 * time.Hour))
	if err != nil {
		t.Fatalf("second cleanup: %v", err)
	}
	if again.Count != 0 || len(again.DeletedIDs) != 0 {
		t.Errorf("second cleanup removed %+v", again)
	}
}

func TestSaverDefaultRoot(t *testing.T) {
	if got := (&Saver{}).rootDir(); got != "data" {
		t.Errorf("default root = %q, want data", got)
	}
}

func TestParseHeaders(t *testing.T) {
	raw := crlf(
		"From: a@b.test",
		"To: c@d.test,",
		" e@f.test",
		"Subject: folded",
		" subject",
		"Date: Mon, 01 Jan 2024 00:00:00 +0000",
		"",
		"body",
	)
	headers, env := parseHeaders(raw)
	if headers["subject"] != "folded subject" {
		t.Errorf("subject = %q", headers["subject"])
	}
	if headers["date"] == "" {
		t.Errorf("date missing")
	}
	if env.From != "a@b.test" {
		t.Errorf("from = %q", env.From)
	}
	// Only the first physical To line is split; the folded continuation is
	// merged into the header value but not into the envelope list.
	if len(env.To) != 1 || env.To[0] != "c@d.test" {
		t.Errorf("to = %v", env.To)
	}
}

func TestSplitAddresses(t *testing.T) {
	got := splitAddresses(" a@b.test , , c@d.test,")
	if len(got) != 2 || got[0] != "a@b.test" || got[1] != "c@d.test" {
		t.Errorf("splitAddresses = %v", got)
	}
	if got := splitAddresses(""); len(got) != 0 {
		t.Errorf("splitAddresses(\"\") = %v", got)
	}
}
