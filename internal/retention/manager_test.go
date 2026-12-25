package retention

import (
	"context"
	"io"
	"log"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/peixotomdb/deadletter/internal/config"
	"github.com/peixotomdb/deadletter/internal/events"
	"github.com/peixotomdb/deadletter/internal/storage"
)

func rawMessage(subject string) []byte {
	return []byte(strings.Join([]string{
		"From: a@b.test",
		"To: c@d.test",
		"Subject: " + subject,
		"",
		"body",
	}, "\r\n") + "\r\n")
}

type fixture struct {
	saver  *storage.Saver
	index  *storage.Index
	store  *config.Store
	bus    *events.Bus
	mgr    *Manager
	old    *storage.Email
	recent *storage.Email
}

// newFixture stores two emails, one received now and one backdated by age,
// and wires a manager with a retention window of windowMinutes.
func newFixture(t *testing.T, windowMinutes int, age time.Duration) *fixture {
	t.Helper()
	saver := &storage.Saver{Root: t.TempDir()}
	store, err := config.NewStore(filepath.Join(t.TempDir(), "config.json"))
	if err != nil {
		t.Fatalf("NewStore: %v", err)
	}
	if _, err := store.UpdateRetention(config.RetentionConfig{Minutes: windowMinutes}); err != nil {
		t.Fatalf("UpdateRetention: %v", err)
	}

	old, err := saver.Save(rawMessage("old"))
	if err != nil {
		t.Fatalf("save old: %v", err)
	}
	old.Immutable.ReceivedAt = time.Now().UTC().Add(-age)
	if err := saver.UpdateState(old); err != nil {
		t.Fatalf("backdate old: %v", err)
	}
	time.Sleep(2 * time.Millisecond)
	recent, err := saver.Save(rawMessage("recent"))
	if err != nil {
		t.Fatalf("save recent: %v", err)
	}

	index := storage.BuildIndex([]*storage.Email{old, recent})
	bus := events.NewBus()
	t.Cleanup(bus.Close)

	mgr := NewManager(Options{
		Saver:  saver,
		Index:  index,
		Config: store,
		Events: bus,
		Logger: log.New(io.Discard, "", 0),
	})
	return &fixture{saver: saver, index: index, store: store, bus: bus, mgr: mgr, old: old, recent: recent}
}

func fileGone(path string) bool {
	_, err := os.Stat(path)
	return os.IsNotExist(err)
}

func TestParseCleanupScope(t *testing.T) {
	cases := map[string]CleanupScope{
		"all":       CleanupScopeAll,
		" ALL ":     CleanupScopeAll,
		"retention": CleanupScopeRetention,
		"":          CleanupScopeRetention,
		"bogus":     CleanupScopeRetention,
	}
	for in, want := range cases {
		if got := ParseCleanupScope(in); got != want {
			t.Errorf("ParseCleanupScope(%q) = %q, want %q", in, got, want)
		}
	}
}

func TestRunRetentionScopeRemovesOnlyExpiredEmails(t *testing.T) {
	fx := newFixture(t, 60, 2*time.Hour)
	ch, unsubscribe := fx.bus.Subscribe()
	defer unsubscribe()

	summary, err := fx.mgr.Run(context.Background(), CleanupScopeRetention)
	if err != nil {
		t.Fatalf("Run: %v", err)
	}
	if summary.Count != 1 || len(summary.DeletedIDs) != 1 || summary.DeletedIDs[0] != fx.old.Immutable.ID {
		t.Fatalf("summary = %+v", summary)
	}
	if !fileGone(fx.old.Immutable.Paths.RawPath) || !fileGone(fx.old.Immutable.Paths.StatePath) {
		t.Errorf("old email files still on disk")
	}
	if fileGone(fx.recent.Immutable.Paths.RawPath) {
		t.Errorf("recent email was deleted")
	}
	if _, ok := fx.index.Get(fx.old.Immutable.ID); ok {
		t.Errorf("old email still in index")
	}
	if _, ok := fx.index.Get(fx.recent.Immutable.ID); !ok {
		t.Errorf("recent email missing from index")
	}
	if fx.index.MetricsSnapshot().TotalEmails != 1 {
		t.Errorf("index metrics not updated: %+v", fx.index.MetricsSnapshot())
	}

	select {
	case evt := <-ch:
		if evt.Type != "retention.cleanup" {
			t.Errorf("event type = %s", evt.Type)
		}
		if evt.Payload["scope"] != CleanupScopeRetention || evt.Payload["deleted"] != 1 || evt.Payload["retention_minutes"] != 60 {
			t.Errorf("event payload = %v", evt.Payload)
		}
	case <-time.After(time.Second):
		t.Fatalf("no cleanup event published")
	}
}

func TestRunRetentionScopeKeepsEmailsInsideWindow(t *testing.T) {
	// Backdated by 30 minutes with a 60 minute window: nothing to remove.
	fx := newFixture(t, 60, 30*time.Minute)
	summary, err := fx.mgr.Run(context.Background(), "")
	if err != nil {
		t.Fatalf("Run: %v", err)
	}
	if summary.Count != 0 || len(summary.DeletedIDs) != 0 {
		t.Errorf("summary = %+v, expected nothing removed", summary)
	}
	if fx.index.MetricsSnapshot().TotalEmails != 2 {
		t.Errorf("index should still hold both emails")
	}
}

func TestRunAllScopeRemovesEverything(t *testing.T) {
	fx := newFixture(t, 60, time.Minute)
	ch, unsubscribe := fx.bus.Subscribe()
	defer unsubscribe()

	summary, err := fx.mgr.Run(context.Background(), CleanupScopeAll)
	if err != nil {
		t.Fatalf("Run: %v", err)
	}
	if summary.Count != 2 {
		t.Fatalf("summary = %+v, want both emails removed", summary)
	}
	if len(fx.index.List()) != 0 {
		t.Errorf("index not emptied")
	}
	listed, err := fx.saver.List()
	if err != nil {
		t.Fatalf("List: %v", err)
	}
	if len(listed) != 0 {
		t.Errorf("disk still holds %d emails", len(listed))
	}

	evt := <-ch
	if evt.Payload["scope"] != CleanupScopeAll {
		t.Errorf("event scope = %v", evt.Payload["scope"])
	}
}

func TestRunWithoutDependenciesFails(t *testing.T) {
	mgr := NewManager(Options{})
	if _, err := mgr.Run(context.Background(), CleanupScopeAll); err == nil {
		t.Fatalf("expected an error when saver and config are missing")
	}
}

func TestRunWithoutIndexOrBus(t *testing.T) {
	saver := &storage.Saver{Root: t.TempDir()}
	store, _ := config.NewStore("")
	if _, err := saver.Save(rawMessage("x")); err != nil {
		t.Fatalf("Save: %v", err)
	}
	mgr := NewManager(Options{Saver: saver, Config: store, Logger: log.New(io.Discard, "", 0)})
	summary, err := mgr.Run(context.Background(), CleanupScopeAll)
	if err != nil {
		t.Fatalf("Run: %v", err)
	}
	if summary.Count != 1 {
		t.Errorf("summary = %+v", summary)
	}
}

func TestStartRunsPeriodicallyUntilCancelled(t *testing.T) {
	fx := newFixture(t, 60, 2*time.Hour)
	ch, unsubscribe := fx.bus.Subscribe()
	defer unsubscribe()

	ctx, cancel := context.WithCancel(context.Background())
	fx.mgr.Start(ctx, 10*time.Millisecond)

	select {
	case evt := <-ch:
		if evt.Type != "retention.cleanup" || evt.Payload["deleted"] != 1 {
			t.Errorf("unexpected first event %+v", evt)
		}
	case <-time.After(2 * time.Second):
		t.Fatalf("periodic cleanup never ran")
	}
	cancel()
}
