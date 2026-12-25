package webhook

import (
	"context"
	"io"
	"log"
	"net/http"
	"net/http/httptest"
	"sync/atomic"
	"testing"
	"time"

	"github.com/peixotomdb/deadletter/internal/events"
)

func quietLogger() *log.Logger {
	return log.New(io.Discard, "", 0)
}

// dropFirst returns a handler that kills the TCP connection on the first
// failures attempts so the client sees a transport error, then succeeds.
func dropFirst(failures int32, attempts *int32, status int) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		n := atomic.AddInt32(attempts, 1)
		if n <= failures {
			hj, ok := w.(http.Hijacker)
			if !ok {
				panic("recorder does not support hijacking")
			}
			conn, _, err := hj.Hijack()
			if err != nil {
				panic(err)
			}
			conn.Close()
			return
		}
		w.WriteHeader(status)
	}
}

func TestForwardDisabledOrWithoutTargetReturnsNil(t *testing.T) {
	f := NewForwarder(nil, BuildIndex(nil), quietLogger(), nil)
	req := mkRequest("wh", time.Now(), "POST", "/x", "")

	if got := f.Forward(context.Background(), req, ForwardConfig{Enabled: false, TargetURL: "http://x.test"}); got != nil {
		t.Errorf("disabled forward returned %+v", got)
	}
	if got := f.Forward(context.Background(), req, ForwardConfig{Enabled: true, TargetURL: ""}); got != nil {
		t.Errorf("forward without target returned %+v", got)
	}
}

func TestForwardSendsMethodPathQueryHeadersAndBody(t *testing.T) {
	var seen struct {
		method, path, query, body, header, host string
	}
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		b, _ := io.ReadAll(r.Body)
		seen.method = r.Method
		seen.path = r.URL.Path
		seen.query = r.URL.RawQuery
		seen.body = string(b)
		seen.header = r.Header.Get("X-Custom")
		seen.host = r.Host
		w.WriteHeader(http.StatusAccepted)
	}))
	defer srv.Close()

	f := NewForwarder(nil, BuildIndex(nil), quietLogger(), nil)
	req := mkRequest("wh", time.Now(), "PUT", "/orders/42", `{"ok":true}`)
	req.Query = "a=1&b=2"
	req.Headers["X-Custom"] = "yes"
	req.Headers["Host"] = "original.test"
	req.Headers["Content-Length"] = "999"

	result := f.Forward(context.Background(), req, ForwardConfig{Enabled: true, TargetURL: srv.URL + "/", TimeoutSeconds: 5})
	if result == nil {
		t.Fatalf("expected a result")
	}
	if result.Error != "" {
		t.Fatalf("unexpected error: %s", result.Error)
	}
	if result.StatusCode != http.StatusAccepted {
		t.Errorf("status = %d", result.StatusCode)
	}
	if result.URL != srv.URL+"/orders/42?a=1&b=2" {
		t.Errorf("url = %s", result.URL)
	}
	if seen.method != "PUT" || seen.path != "/orders/42" || seen.query != "a=1&b=2" || seen.body != `{"ok":true}` {
		t.Errorf("upstream saw %+v", seen)
	}
	if seen.header != "yes" {
		t.Errorf("custom header not forwarded")
	}
	if seen.host == "original.test" {
		t.Errorf("Host header must not be copied from the captured request")
	}
}

func TestForwardRetriesAfterTransportFailure(t *testing.T) {
	var attempts int32
	srv := httptest.NewServer(dropFirst(1, &attempts, http.StatusOK))
	defer srv.Close()

	f := NewForwarder(nil, BuildIndex(nil), quietLogger(), nil)
	req := mkRequest("wh", time.Now(), "POST", "/hook", "payload")

	start := time.Now()
	result := f.Forward(context.Background(), req, ForwardConfig{
		Enabled:        true,
		TargetURL:      srv.URL,
		TimeoutSeconds: 5,
		RetryCount:     2,
		RetryDelayMs:   20,
	})
	elapsed := time.Since(start)

	if result == nil || result.Error != "" {
		t.Fatalf("expected success after retry, got %+v", result)
	}
	if result.StatusCode != http.StatusOK {
		t.Errorf("status = %d", result.StatusCode)
	}
	if got := atomic.LoadInt32(&attempts); got != 2 {
		t.Errorf("attempts = %d, want 2 (one failure, one success)", got)
	}
	if elapsed < 20*time.Millisecond {
		t.Errorf("retry delay not honoured, elapsed %v", elapsed)
	}
}

func TestForwardGivesUpAfterRetryCount(t *testing.T) {
	var attempts int32
	srv := httptest.NewServer(dropFirst(100, &attempts, http.StatusOK))
	defer srv.Close()

	f := NewForwarder(nil, BuildIndex(nil), quietLogger(), nil)
	req := mkRequest("wh", time.Now(), "POST", "/hook", "payload")

	result := f.Forward(context.Background(), req, ForwardConfig{
		Enabled:        true,
		TargetURL:      srv.URL,
		TimeoutSeconds: 5,
		RetryCount:     2,
		RetryDelayMs:   1,
	})
	if result == nil || result.Error == "" {
		t.Fatalf("expected a failure result, got %+v", result)
	}
	if got := atomic.LoadInt32(&attempts); got != 3 {
		t.Errorf("attempts = %d, want 3 (initial plus two retries)", got)
	}
}

func TestForwardDoesNotRetryOnHTTPErrorStatus(t *testing.T) {
	var attempts int32
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		atomic.AddInt32(&attempts, 1)
		w.WriteHeader(http.StatusInternalServerError)
	}))
	defer srv.Close()

	f := NewForwarder(nil, BuildIndex(nil), quietLogger(), nil)
	req := mkRequest("wh", time.Now(), "POST", "/hook", "")
	result := f.Forward(context.Background(), req, ForwardConfig{Enabled: true, TargetURL: srv.URL, TimeoutSeconds: 5, RetryCount: 3, RetryDelayMs: 1})
	if result == nil || result.Error != "" || result.StatusCode != 500 {
		t.Fatalf("result = %+v", result)
	}
	// A 5xx is a delivered response, not a transport error, so no retry.
	if got := atomic.LoadInt32(&attempts); got != 1 {
		t.Errorf("attempts = %d, want 1", got)
	}
}

func TestForwardUnreachableTarget(t *testing.T) {
	f := NewForwarder(nil, BuildIndex(nil), quietLogger(), nil)
	req := mkRequest("wh", time.Now(), "POST", "/hook", "")
	result := f.Forward(context.Background(), req, ForwardConfig{Enabled: true, TargetURL: "http://127.0.0.1:1", TimeoutSeconds: 1})
	if result == nil || result.Error == "" {
		t.Fatalf("expected a transport error, got %+v", result)
	}
	if result.URL != "http://127.0.0.1:1/hook" {
		t.Errorf("url = %s", result.URL)
	}
}

func TestReplay(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusNoContent)
	}))
	defer srv.Close()

	store := &Store{Root: t.TempDir()}
	req := mkRequest("wh-1", time.Now().UTC(), "POST", "/hook", "x")
	if err := store.Save(req); err != nil {
		t.Fatalf("Save: %v", err)
	}
	idx := BuildIndex([]*Request{req})
	bus := events.NewBus()
	defer bus.Close()
	ch, unsubscribe := bus.Subscribe()
	defer unsubscribe()

	f := NewForwarder(store, idx, quietLogger(), bus)

	if _, err := f.Replay(context.Background(), "missing", srv.URL); err == nil {
		t.Errorf("replay of unknown id should fail")
	}

	result, err := f.Replay(context.Background(), "wh-1", srv.URL)
	if err != nil {
		t.Fatalf("Replay: %v", err)
	}
	if !result.Success || result.StatusCode != http.StatusNoContent || result.ID != "wh-1" || result.URL != srv.URL {
		t.Errorf("result = %+v", result)
	}

	reloaded, err := store.Load("wh-1")
	if err != nil {
		t.Fatalf("Load: %v", err)
	}
	if reloaded.State.ReplayCount != 1 || reloaded.State.LastReplayed.IsZero() {
		t.Errorf("replay state not persisted: %+v", reloaded.State)
	}

	var types []string
	for i := 0; i < 2; i++ {
		select {
		case evt := <-ch:
			types = append(types, evt.Type)
		case <-time.After(time.Second):
			t.Fatalf("timed out waiting for replay events, got %v", types)
		}
	}
	if types[0] != "webhook.replay.started" || types[1] != "webhook.replay.completed" {
		t.Errorf("events = %v", types)
	}
}

func TestReplayFailurePublishesFailedEvent(t *testing.T) {
	req := mkRequest("wh-1", time.Now().UTC(), "POST", "/hook", "x")
	idx := BuildIndex([]*Request{req})
	bus := events.NewBus()
	defer bus.Close()
	ch, unsubscribe := bus.Subscribe()
	defer unsubscribe()

	f := NewForwarder(nil, idx, quietLogger(), bus)
	result, err := f.Replay(context.Background(), "wh-1", "http://127.0.0.1:1")
	if err != nil {
		t.Fatalf("Replay returned error instead of a failed result: %v", err)
	}
	if result.Success || result.Message == "" {
		t.Errorf("result = %+v", result)
	}
	if req.State.ReplayCount != 0 {
		t.Errorf("failed replay must not bump the replay count")
	}

	<-ch // started
	select {
	case evt := <-ch:
		if evt.Type != "webhook.replay.failed" {
			t.Errorf("second event = %s", evt.Type)
		}
	case <-time.After(time.Second):
		t.Fatalf("no failed event")
	}
}

func TestDefaultForwardConfig(t *testing.T) {
	cfg := DefaultForwardConfig()
	if cfg.Enabled || cfg.TimeoutSeconds != 30 || cfg.RetryCount != 0 || cfg.RetryDelayMs != 1000 {
		t.Errorf("defaults = %+v", cfg)
	}
}
