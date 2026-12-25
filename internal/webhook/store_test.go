package webhook

import (
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func mkRequest(id string, receivedAt time.Time, method, path, body string) *Request {
	return &Request{
		ID:            id,
		ReceivedAt:    receivedAt,
		Method:        method,
		Path:          path,
		Headers:       map[string]string{"Content-Type": "application/json"},
		ContentType:   "application/json",
		Body:          body,
		BodySizeBytes: len(body),
		RemoteAddr:    "127.0.0.1",
		State:         RequestState{IndexedAt: receivedAt},
	}
}

func TestStoreSaveWritesPerDayJSON(t *testing.T) {
	root := t.TempDir()
	store := &Store{Root: root}
	at := time.Date(2024, 3, 9, 10, 11, 12, 0, time.UTC)
	req := mkRequest("wh-1", at, "POST", "/orders", `{"a":1}`)

	if err := store.Save(req); err != nil {
		t.Fatalf("Save: %v", err)
	}
	path := filepath.Join(root, "2024-03-09", "wh-1.json")
	data, err := os.ReadFile(path)
	if err != nil {
		t.Fatalf("expected %s to exist: %v", path, err)
	}
	var onDisk Request
	if err := json.Unmarshal(data, &onDisk); err != nil {
		t.Fatalf("stored file is not valid JSON: %v", err)
	}
	if onDisk.ID != "wh-1" || onDisk.Method != "POST" || onDisk.Path != "/orders" || onDisk.Body != `{"a":1}` {
		t.Errorf("stored request = %+v", onDisk)
	}
}

func TestStoreListLoadAndOrdering(t *testing.T) {
	store := &Store{Root: t.TempDir()}
	base := time.Date(2024, 1, 1, 0, 0, 0, 0, time.UTC)
	for i := 0; i < 3; i++ {
		// Spread across days to exercise the directory walk.
		req := mkRequest(fmt.Sprintf("wh-%d", i), base.Add(time.Duration(i)*36*time.Hour), "GET", "/p", "")
		if err := store.Save(req); err != nil {
			t.Fatalf("Save %d: %v", i, err)
		}
	}

	listed, err := store.List()
	if err != nil {
		t.Fatalf("List: %v", err)
	}
	if len(listed) != 3 {
		t.Fatalf("listed %d, want 3", len(listed))
	}
	if listed[0].ID != "wh-2" || listed[1].ID != "wh-1" || listed[2].ID != "wh-0" {
		t.Errorf("order = %s,%s,%s, want newest first", listed[0].ID, listed[1].ID, listed[2].ID)
	}

	got, err := store.Load("wh-1")
	if err != nil {
		t.Fatalf("Load: %v", err)
	}
	if got.ID != "wh-1" {
		t.Errorf("Load returned %s", got.ID)
	}
	if _, err := store.Load("nope"); err == nil || !strings.Contains(err.Error(), "not found") {
		t.Errorf("Load unknown id error = %v", err)
	}
}

func TestStoreListMissingRootIsEmpty(t *testing.T) {
	store := &Store{Root: filepath.Join(t.TempDir(), "missing")}
	listed, err := store.List()
	if err != nil {
		t.Fatalf("List: %v", err)
	}
	if len(listed) != 0 {
		t.Errorf("expected no requests, got %d", len(listed))
	}
	count, err := store.CleanupAll()
	if err != nil || count != 0 {
		t.Errorf("CleanupAll on missing root = %d, %v", count, err)
	}
}

func TestStoreUpdateStateOverwrites(t *testing.T) {
	store := &Store{Root: t.TempDir()}
	req := mkRequest("wh-1", time.Now().UTC(), "POST", "/x", "b")
	if err := store.Save(req); err != nil {
		t.Fatalf("Save: %v", err)
	}
	req.State.ReplayCount = 2
	req.ForwardResult = &ForwardResult{URL: "http://up.test/x", StatusCode: 204}
	if err := store.UpdateState(req); err != nil {
		t.Fatalf("UpdateState: %v", err)
	}
	got, err := store.Load("wh-1")
	if err != nil {
		t.Fatalf("Load: %v", err)
	}
	if got.State.ReplayCount != 2 || got.ForwardResult == nil || got.ForwardResult.StatusCode != 204 {
		t.Errorf("state not persisted: %+v forward=%+v", got.State, got.ForwardResult)
	}
}

func TestStoreCleanup(t *testing.T) {
	store := &Store{Root: t.TempDir()}
	now := time.Now().UTC()
	old := mkRequest("old", now.Add(-48*time.Hour), "POST", "/a", "")
	fresh := mkRequest("fresh", now, "POST", "/b", "")
	for _, req := range []*Request{old, fresh} {
		if err := store.Save(req); err != nil {
			t.Fatalf("Save: %v", err)
		}
	}

	count, err := store.CleanupOlderThan(now.Add(-24 * time.Hour))
	if err != nil {
		t.Fatalf("CleanupOlderThan: %v", err)
	}
	if count != 1 {
		t.Errorf("removed %d, want 1", count)
	}
	listed, _ := store.List()
	if len(listed) != 1 || listed[0].ID != "fresh" {
		t.Errorf("remaining = %v", listed)
	}

	count, err = store.CleanupAll()
	if err != nil {
		t.Fatalf("CleanupAll: %v", err)
	}
	if count != 1 {
		t.Errorf("CleanupAll removed %d, want 1", count)
	}
	listed, _ = store.List()
	if len(listed) != 0 {
		t.Errorf("expected empty store, got %d", len(listed))
	}
}

func TestStoreDefaultRoot(t *testing.T) {
	if got := (&Store{}).rootDir(); got != "data/webhooks" {
		t.Errorf("default root = %q", got)
	}
}

func TestIndexBuildAddGetListRemove(t *testing.T) {
	now := time.Now()
	idx := BuildIndex([]*Request{
		mkRequest("a", now.Add(-2*time.Second), "POST", "/a", "aaa"),
		mkRequest("c", now, "GET", "/c", "c"),
		mkRequest("b", now.Add(-time.Second), "PUT", "/b", "bb"),
	})

	listed := idx.List()
	if len(listed) != 3 || listed[0].ID != "c" || listed[1].ID != "b" || listed[2].ID != "a" {
		t.Fatalf("list order wrong: %v", listed)
	}
	m := idx.MetricsSnapshot()
	if m.TotalRequests != 3 || m.TotalBytes != 6 || strings.Join(m.LastIDs, ",") != "c,b,a" {
		t.Errorf("metrics = %+v", m)
	}

	idx.Add(mkRequest("d", now.Add(time.Second), "DELETE", "/d", "dddd"))
	idx.Add(nil)
	if got, ok := idx.Get("d"); !ok || got.Method != "DELETE" {
		t.Errorf("Get(d) = %v, %v", got, ok)
	}
	if idx.List()[0].ID != "d" {
		t.Errorf("Add must prepend")
	}
	m = idx.MetricsSnapshot()
	if m.TotalRequests != 4 || m.TotalBytes != 10 || m.LastIDs[0] != "d" {
		t.Errorf("metrics after add = %+v", m)
	}

	idx.Remove([]string{"b", "", "zzz"})
	if _, ok := idx.Get("b"); ok {
		t.Errorf("b should be gone")
	}
	m = idx.MetricsSnapshot()
	if m.TotalRequests != 3 || m.TotalBytes != 8 || strings.Join(m.LastIDs, ",") != "d,c,a" {
		t.Errorf("metrics after remove = %+v", m)
	}

	idx.Reset()
	if len(idx.List()) != 0 || idx.MetricsSnapshot().TotalRequests != 0 {
		t.Errorf("Reset did not clear the index")
	}
	if _, ok := idx.Get("a"); ok {
		t.Errorf("Get after Reset should miss")
	}

	var nilIdx *Index
	nilIdx.Remove([]string{"a"})
}

func TestIndexLastIDsCapped(t *testing.T) {
	idx := BuildIndex(nil)
	now := time.Now()
	for i := 0; i < 22; i++ {
		idx.Add(mkRequest(fmt.Sprintf("r%02d", i), now.Add(time.Duration(i)*time.Millisecond), "POST", "/", ""))
	}
	if got := len(idx.MetricsSnapshot().LastIDs); got != 20 {
		t.Errorf("LastIDs = %d, want 20", got)
	}
}

func TestIndexTimelineEvents(t *testing.T) {
	if got := BuildIndex(nil).TimelineEvents(); len(got) != 1 || !strings.Contains(got[0], "No webhooks") {
		t.Errorf("empty timeline = %v", got)
	}

	now := time.Now()
	idx := BuildIndex([]*Request{
		mkRequest("1", now, "POST", "/orders", ""),
		mkRequest("2", now.Add(-time.Second), "POST", "/orders", ""),
		mkRequest("3", now.Add(-2*time.Second), "GET", "/ping", ""),
		mkRequest("4", now.Add(-time.Hour), "GET", "/old", ""),
	})
	events := strings.Join(idx.TimelineEvents(), "\n")
	if !strings.Contains(events, "Last webhook received just now") || !strings.Contains(events, "POST /orders") {
		t.Errorf("missing latest line: %s", events)
	}
	if !strings.Contains(events, "3 webhooks in the last 5 minutes") || !strings.Contains(events, "2 POST") || !strings.Contains(events, "1 GET") {
		t.Errorf("missing method breakdown: %s", events)
	}

	stale := BuildIndex([]*Request{mkRequest("4", now.Add(-time.Hour), "GET", "/old", "")})
	if got := strings.Join(stale.TimelineEvents(), "\n"); !strings.Contains(got, "No webhooks captured in the last 5 minutes") {
		t.Errorf("stale timeline = %s", got)
	}
}
