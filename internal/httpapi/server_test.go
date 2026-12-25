package httpapi

import (
	"bytes"
	"encoding/json"
	"io"
	"log"
	"net"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/peixotomdb/deadletter/internal/config"
	"github.com/peixotomdb/deadletter/internal/events"
	"github.com/peixotomdb/deadletter/internal/retention"
	smtpsink "github.com/peixotomdb/deadletter/internal/smtp"
	"github.com/peixotomdb/deadletter/internal/storage"
	"github.com/peixotomdb/deadletter/internal/webhook"
)

type testEnv struct {
	server  *Server
	router  *gin.Engine
	saver   *storage.Saver
	index   *storage.Index
	store   *config.Store
	bus     *events.Bus
	whStore *webhook.Store
	whIndex *webhook.Index
}

// newEnv builds a Server on top of real storage, config and webhook stores in
// temporary directories. Kafka and Redis stay nil on purpose.
func newEnv(t *testing.T) *testEnv {
	t.Helper()
	root := t.TempDir()
	saver := &storage.Saver{Root: filepath.Join(root, "emails")}
	index := storage.BuildIndex(nil)
	store, err := config.NewStore(filepath.Join(root, "config.json"))
	if err != nil {
		t.Fatalf("NewStore: %v", err)
	}
	bus := events.NewBus()
	t.Cleanup(bus.Close)
	logger := log.New(io.Discard, "", 0)

	whStore := &webhook.Store{Root: filepath.Join(root, "webhooks")}
	whIndex := webhook.BuildIndex(nil)
	forwarder := webhook.NewForwarder(whStore, whIndex, logger, bus)

	mgr := retention.NewManager(retention.Options{Saver: saver, Index: index, Config: store, Events: bus, Logger: logger})

	srv := NewServer(Options{
		Addr:             "127.0.0.1:0",
		Logger:           logger,
		Saver:            saver,
		Index:            index,
		Events:           bus,
		ConfigStore:      store,
		Retention:        mgr,
		Version:          "v9.9.9",
		DataDir:          root,
		SMTPAddr:         "127.0.0.1:1",
		StartedAt:        time.Now().Add(-5 * time.Second),
		WebhookStore:     whStore,
		WebhookIndex:     whIndex,
		WebhookForwarder: forwarder,
	})

	return &testEnv{
		server:  srv,
		router:  srv.buildRouter(),
		saver:   saver,
		index:   index,
		store:   store,
		bus:     bus,
		whStore: whStore,
		whIndex: whIndex,
	}
}

func (e *testEnv) do(t *testing.T, method, path string, body interface{}, headers ...string) *httptest.ResponseRecorder {
	t.Helper()
	var reader io.Reader
	switch b := body.(type) {
	case nil:
	case string:
		reader = strings.NewReader(b)
	case []byte:
		reader = bytes.NewReader(b)
	default:
		data, err := json.Marshal(b)
		if err != nil {
			t.Fatalf("marshal body: %v", err)
		}
		reader = bytes.NewReader(data)
	}
	req := httptest.NewRequest(method, path, reader)
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	for i := 0; i+1 < len(headers); i += 2 {
		req.Header.Set(headers[i], headers[i+1])
	}
	rec := httptest.NewRecorder()
	e.router.ServeHTTP(rec, req)
	return rec
}

func decodeJSON(t *testing.T, rec *httptest.ResponseRecorder, into interface{}) {
	t.Helper()
	if ct := rec.Header().Get("Content-Type"); !strings.Contains(ct, "application/json") {
		t.Fatalf("content type = %q, body = %s", ct, rec.Body.String())
	}
	if err := json.Unmarshal(rec.Body.Bytes(), into); err != nil {
		t.Fatalf("decode %q: %v", rec.Body.String(), err)
	}
}

func (e *testEnv) saveEmail(t *testing.T, from, subject string) *storage.Email {
	t.Helper()
	raw := []byte("From: " + from + "\r\nTo: to@example.test\r\nSubject: " + subject + "\r\nContent-Type: text/plain\r\n\r\nbody\r\n")
	email, err := e.saver.Save(raw)
	if err != nil {
		t.Fatalf("Save: %v", err)
	}
	e.index.Add(email)
	return email
}

func TestNewServerDefaults(t *testing.T) {
	srv := NewServer(Options{})
	if srv.Addr != ":8025" {
		t.Errorf("default addr = %q", srv.Addr)
	}
	if srv.Logger == nil {
		t.Errorf("logger should default")
	}
}

func TestHealth(t *testing.T) {
	env := newEnv(t)
	env.saveEmail(t, "a@b.test", "one")

	rec := env.do(t, http.MethodGet, "/health", nil)
	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d", rec.Code)
	}
	var resp struct {
		Version       string `json:"version"`
		UptimeSeconds int64  `json:"uptime_seconds"`
		Metrics       struct {
			TotalEmails int `json:"total_emails"`
		} `json:"metrics"`
		Timeline  []string `json:"timeline"`
		Retention struct {
			Config config.RetentionConfig `json:"config"`
		} `json:"retention"`
		Webhooks struct {
			Config map[string]interface{} `json:"config"`
		} `json:"webhooks"`
	}
	decodeJSON(t, rec, &resp)
	if resp.Version != "v9.9.9" {
		t.Errorf("version = %q", resp.Version)
	}
	if resp.UptimeSeconds < 4 {
		t.Errorf("uptime = %d", resp.UptimeSeconds)
	}
	if resp.Metrics.TotalEmails != 1 {
		t.Errorf("total emails = %d", resp.Metrics.TotalEmails)
	}
	if len(resp.Timeline) == 0 {
		t.Errorf("timeline empty")
	}
	if resp.Retention.Config.Minutes != config.DefaultRetentionConfig().Minutes {
		t.Errorf("retention = %+v", resp.Retention.Config)
	}
	for _, secret := range []string{"verification_secret", "target_url"} {
		if _, leaked := resp.Webhooks.Config[secret]; leaked {
			t.Errorf("/health leaks %s", secret)
		}
	}
}

func TestListEmails(t *testing.T) {
	env := newEnv(t)

	rec := env.do(t, http.MethodGet, "/emails", nil)
	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d", rec.Code)
	}
	var list EmailListResponse
	decodeJSON(t, rec, &list)
	if len(list.Items) != 0 {
		t.Fatalf("expected empty list, got %d", len(list.Items))
	}

	first := env.saveEmail(t, "a@b.test", "=?UTF-8?Q?Ol=C3=A1?=")
	time.Sleep(2 * time.Millisecond)
	second := env.saveEmail(t, "a@b.test", "second")

	rec = env.do(t, http.MethodGet, "/emails", nil)
	decodeJSON(t, rec, &list)
	if len(list.Items) != 2 {
		t.Fatalf("expected 2 items, got %d", len(list.Items))
	}
	if list.Items[0].Immutable.ID != second.Immutable.ID || list.Items[1].Immutable.ID != first.Immutable.ID {
		t.Errorf("list is not newest first: %s, %s", list.Items[0].Immutable.ID, list.Items[1].Immutable.ID)
	}
	if got := list.Items[1].Immutable.Headers["subject"]; got != "Olá" {
		t.Errorf("subject should be MIME decoded, got %q", got)
	}
	if len(list.Items[0].Parsed.Bodies) != 0 {
		t.Errorf("list must not include parsed bodies")
	}

	// A browser navigation without a UI configured falls through to 404.
	rec = env.do(t, http.MethodGet, "/emails", nil, "Accept", "text/html")
	if rec.Code != http.StatusNotFound {
		t.Errorf("HTML request without UI status = %d", rec.Code)
	}
}

func TestGetEmailAndRaw(t *testing.T) {
	env := newEnv(t)
	email := env.saveEmail(t, "a@b.test", "detail")

	rec := env.do(t, http.MethodGet, "/emails/"+email.Immutable.ID, nil)
	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d: %s", rec.Code, rec.Body.String())
	}
	var resp EmailResponse
	decodeJSON(t, rec, &resp)
	if resp.Item.Immutable.ID != email.Immutable.ID {
		t.Errorf("id = %s", resp.Item.Immutable.ID)
	}
	if len(resp.Item.Parsed.Bodies) != 1 {
		t.Errorf("detail must include parsed bodies, got %+v", resp.Item.Parsed)
	}

	rec = env.do(t, http.MethodGet, "/emails/"+email.Immutable.ID+"/raw", nil)
	if rec.Code != http.StatusOK {
		t.Fatalf("raw status = %d", rec.Code)
	}
	if ct := rec.Header().Get("Content-Type"); ct != "message/rfc822" {
		t.Errorf("raw content type = %q", ct)
	}
	if !strings.Contains(rec.Body.String(), "Subject: detail") {
		t.Errorf("raw body = %q", rec.Body.String())
	}

	for _, path := range []string{"/emails/nope", "/emails/nope/raw"} {
		rec = env.do(t, http.MethodGet, path, nil)
		if rec.Code != http.StatusNotFound {
			t.Errorf("%s status = %d", path, rec.Code)
		}
		var errResp ErrorResponse
		decodeJSON(t, rec, &errResp)
		if errResp.Error != "email not found" {
			t.Errorf("%s error = %q", path, errResp.Error)
		}
	}

	// Raw file missing on disk yields a 500 with a generic message.
	if err := os.Remove(email.Immutable.Paths.RawPath); err != nil {
		t.Fatalf("remove raw: %v", err)
	}
	rec = env.do(t, http.MethodGet, "/emails/"+email.Immutable.ID+"/raw", nil)
	if rec.Code != http.StatusInternalServerError {
		t.Errorf("missing raw status = %d", rec.Code)
	}
}

func TestSendTestEmail(t *testing.T) {
	env := newEnv(t)

	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatalf("listen: %v", err)
	}
	sink := smtpsink.NewServer(ln.Addr().String(), log.New(io.Discard, "", 0), env.saver, env.index, env.bus)
	go sink.Serve(ln)
	t.Cleanup(func() { ln.Close() })
	env.server.SMTPAddr = ln.Addr().String()

	ch, unsubscribe := env.bus.Subscribe()
	defer unsubscribe()

	rec := env.do(t, http.MethodPost, "/emails/send-test", map[string]interface{}{
		"template": "welcome",
		"subject":  "Custom subject",
	})
	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d: %s", rec.Code, rec.Body.String())
	}
	var resp sendTestResponse
	decodeJSON(t, rec, &resp)
	if !resp.OK || resp.Target != ln.Addr().String() {
		t.Errorf("response = %+v", resp)
	}

	select {
	case evt := <-ch:
		if evt.Type != "email.received" || evt.Payload["subject"] != "Custom subject" {
			t.Errorf("event = %+v", evt)
		}
		id := evt.Payload["id"].(string)
		email, ok := env.index.Get(id)
		if !ok {
			t.Fatalf("sent email not indexed")
		}
		if email.Immutable.Envelope.From != "Acme <noreply@acme.test>" {
			t.Errorf("from = %q", email.Immutable.Envelope.From)
		}
		if len(email.Parsed.Bodies) != 2 {
			t.Errorf("welcome template should produce text and html parts, got %d", len(email.Parsed.Bodies))
		}
	case <-time.After(3 * time.Second):
		t.Fatalf("email never reached the index")
	}
}

func TestSendTestEmailErrors(t *testing.T) {
	env := newEnv(t)

	rec := env.do(t, http.MethodPost, "/emails/send-test", "{not json")
	if rec.Code != http.StatusBadRequest {
		t.Errorf("invalid body status = %d", rec.Code)
	}

	// SMTPAddr points at a closed port, so dispatch fails fast.
	rec = env.do(t, http.MethodPost, "/emails/send-test", map[string]interface{}{"template": "plain"})
	if rec.Code != http.StatusBadGateway {
		t.Fatalf("unreachable sink status = %d: %s", rec.Code, rec.Body.String())
	}
	var resp sendTestResponse
	decodeJSON(t, rec, &resp)
	if resp.OK || resp.Error == "" {
		t.Errorf("response = %+v", resp)
	}
}

func TestResolveTemplateAndBuildMIME(t *testing.T) {
	for _, name := range []string{"welcome", "receipt", "reset", "alert", "otp", "plain", "unknown"} {
		tpl := resolveTemplate(sendTestRequest{Template: name})
		if tpl.From == "" || len(tpl.To) == 0 || tpl.Subject == "" {
			t.Errorf("template %s incomplete: %+v", name, tpl)
		}
		raw := string(buildMIME(tpl))
		if !strings.HasPrefix(raw, "From: "+tpl.From+"\r\n") || !strings.Contains(raw, "Subject: "+tpl.Subject+"\r\n") {
			t.Errorf("template %s MIME headers wrong:\n%s", name, raw)
		}
		if tpl.HTML != "" && tpl.Text != "" && !strings.Contains(raw, "multipart/alternative") {
			t.Errorf("template %s should be multipart", name)
		}
	}

	custom := resolveTemplate(sendTestRequest{Template: "plain", From: "me@x.test", To: []string{"a@x.test", "b@x.test"}, Text: "only text"})
	raw := string(buildMIME(custom))
	if !strings.Contains(raw, "To: a@x.test, b@x.test\r\n") || !strings.Contains(raw, "Content-Type: text/plain") || strings.Contains(raw, "multipart") {
		t.Errorf("custom text only MIME:\n%s", raw)
	}

	if got := stripAngles("Name <addr@x.test>"); got != "addr@x.test" {
		t.Errorf("stripAngles = %q", got)
	}
	if got := stripAngles("  bare@x.test "); got != "bare@x.test" {
		t.Errorf("stripAngles bare = %q", got)
	}
	host, port := splitHostPort(":1025")
	if host != "127.0.0.1" || port != "1025" {
		t.Errorf("splitHostPort(:1025) = %s, %s", host, port)
	}
	host, port = splitHostPort("garbage")
	if host != "127.0.0.1" || port != "1025" {
		t.Errorf("splitHostPort(garbage) = %s, %s", host, port)
	}
}

func TestReplayConfigEndpoints(t *testing.T) {
	env := newEnv(t)

	rec := env.do(t, http.MethodGet, "/config/replay", nil)
	if rec.Code != http.StatusOK {
		t.Fatalf("GET status = %d", rec.Code)
	}
	var getResp struct {
		Config config.ReplayConfig `json:"config"`
	}
	decodeJSON(t, rec, &getResp)
	if getResp.Config != config.DefaultReplayConfig() {
		t.Errorf("default replay config = %+v", getResp.Config)
	}

	// Partial update keeps the untouched fields.
	rec = env.do(t, http.MethodPut, "/config/replay", map[string]interface{}{"enabled": true, "host": "relay.test", "port": 2525})
	if rec.Code != http.StatusOK {
		t.Fatalf("PUT status = %d: %s", rec.Code, rec.Body.String())
	}
	decodeJSON(t, rec, &getResp)
	want := config.ReplayConfig{Enabled: true, Host: "relay.test", Port: 2525, HELONickname: "deadletter", TimeoutSeconds: 30}
	if getResp.Config != want {
		t.Errorf("updated = %+v, want %+v", getResp.Config, want)
	}
	if env.store.Replay() != want {
		t.Errorf("store not updated: %+v", env.store.Replay())
	}

	cases := []struct {
		name string
		body interface{}
	}{
		{"invalid json", "{"},
		{"port out of range", map[string]interface{}{"port": 70000}},
		{"negative timeout", map[string]interface{}{"timeout_seconds": -1}},
	}
	for _, tc := range cases {
		rec = env.do(t, http.MethodPut, "/config/replay", tc.body)
		if rec.Code != http.StatusBadRequest {
			t.Errorf("%s: status = %d", tc.name, rec.Code)
		}
		var errResp map[string]string
		decodeJSON(t, rec, &errResp)
		if errResp["error"] == "" {
			t.Errorf("%s: missing error message", tc.name)
		}
	}
}

func TestRetentionConfigEndpoints(t *testing.T) {
	env := newEnv(t)

	rec := env.do(t, http.MethodGet, "/config/retention", nil)
	if rec.Code != http.StatusOK {
		t.Fatalf("GET status = %d", rec.Code)
	}
	var resp struct {
		Config config.RetentionConfig `json:"config"`
		Error  string                 `json:"error"`
	}
	decodeJSON(t, rec, &resp)
	if resp.Config.Minutes != config.DefaultRetentionConfig().Minutes {
		t.Errorf("default retention = %+v", resp.Config)
	}

	cases := []struct {
		name        string
		body        interface{}
		wantStatus  int
		wantMinutes int
	}{
		{"minutes", map[string]int{"minutes": 90}, http.StatusOK, 90},
		{"days", map[string]int{"days": 2}, http.StatusOK, 2 * 24 * 60},
		{"minutes beat days", map[string]int{"minutes": 15, "days": 2}, http.StatusOK, 15},
		{"empty payload", map[string]int{}, http.StatusBadRequest, 0},
		{"zero minutes", map[string]int{"minutes": 0}, http.StatusBadRequest, 0},
		{"negative days", map[string]int{"days": -1}, http.StatusBadRequest, 0},
		{"invalid json", "nope", http.StatusBadRequest, 0},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			rec := env.do(t, http.MethodPut, "/config/retention", tc.body)
			if rec.Code != tc.wantStatus {
				t.Fatalf("status = %d, body = %s", rec.Code, rec.Body.String())
			}
			decodeJSON(t, rec, &resp)
			if tc.wantStatus == http.StatusOK {
				if resp.Config.Minutes != tc.wantMinutes {
					t.Errorf("minutes = %d, want %d", resp.Config.Minutes, tc.wantMinutes)
				}
				if env.store.Retention().Minutes != tc.wantMinutes {
					t.Errorf("store minutes = %d", env.store.Retention().Minutes)
				}
			} else if resp.Error == "" {
				t.Errorf("expected an error message")
			}
		})
	}
}

func TestRetentionCleanupEndpoints(t *testing.T) {
	env := newEnv(t)
	if _, err := env.store.UpdateRetention(config.RetentionConfig{Minutes: 60}); err != nil {
		t.Fatalf("UpdateRetention: %v", err)
	}

	old := env.saveEmail(t, "a@b.test", "old")
	old.Immutable.ReceivedAt = time.Now().UTC().Add(-2 * time.Hour)
	if err := env.saver.UpdateState(old); err != nil {
		t.Fatalf("backdate: %v", err)
	}
	time.Sleep(2 * time.Millisecond)
	fresh := env.saveEmail(t, "a@b.test", "fresh")

	var resp struct {
		Summary storage.CleanupSummary `json:"summary"`
	}
	rec := env.do(t, http.MethodPost, "/retention/cleanup", nil)
	if rec.Code != http.StatusOK {
		t.Fatalf("cleanup status = %d: %s", rec.Code, rec.Body.String())
	}
	decodeJSON(t, rec, &resp)
	if resp.Summary.Count != 1 || resp.Summary.DeletedIDs[0] != old.Immutable.ID {
		t.Errorf("summary = %+v", resp.Summary)
	}
	if _, ok := env.index.Get(fresh.Immutable.ID); !ok {
		t.Errorf("fresh email removed by retention cleanup")
	}

	rec = env.do(t, http.MethodPost, "/retention/cleanup?scope=all", nil)
	if rec.Code != http.StatusOK {
		t.Fatalf("cleanup all status = %d", rec.Code)
	}
	decodeJSON(t, rec, &resp)
	if resp.Summary.Count != 1 || len(env.index.List()) != 0 {
		t.Errorf("scope=all summary = %+v, index size = %d", resp.Summary, len(env.index.List()))
	}

	env.saveEmail(t, "a@b.test", "again")
	rec = env.do(t, http.MethodPost, "/retention/cleanup/all", nil)
	if rec.Code != http.StatusOK {
		t.Fatalf("cleanup/all status = %d", rec.Code)
	}
	decodeJSON(t, rec, &resp)
	if resp.Summary.Count != 1 {
		t.Errorf("cleanup/all summary = %+v", resp.Summary)
	}

	env.server.Retention = nil
	env.router = env.server.buildRouter()
	rec = env.do(t, http.MethodPost, "/retention/cleanup", nil)
	if rec.Code != http.StatusServiceUnavailable {
		t.Errorf("without manager status = %d", rec.Code)
	}
}

func TestReplayWithoutServiceIsUnavailable(t *testing.T) {
	env := newEnv(t)
	rec := env.do(t, http.MethodPost, "/replay", map[string]string{"id": "x"})
	if rec.Code != http.StatusServiceUnavailable {
		t.Errorf("status = %d", rec.Code)
	}
	var errResp map[string]string
	decodeJSON(t, rec, &errResp)
	if errResp["error"] == "" {
		t.Errorf("expected an error message")
	}
}

func TestWebhookCatchAllStoresRequestAndRespondsAsConfigured(t *testing.T) {
	env := newEnv(t)
	if _, err := env.store.UpdateWebhook(config.WebhookConfig{
		Response: config.WebhookResponseConfig{StatusCode: 202, Body: `{"queued":true}`},
	}); err != nil {
		t.Fatalf("UpdateWebhook: %v", err)
	}
	ch, unsubscribe := env.bus.Subscribe()
	defer unsubscribe()

	rec := env.do(t, http.MethodPost, "/webhooks/orders/42?source=stripe", `{"id":42}`,
		"X-Custom", "yes", "User-Agent", "tester/1.0")
	if rec.Code != 202 {
		t.Fatalf("status = %d, want 202", rec.Code)
	}
	if rec.Body.String() != `{"queued":true}` {
		t.Errorf("body = %s", rec.Body.String())
	}
	if ct := rec.Header().Get("Content-Type"); ct != "application/json" {
		t.Errorf("content type = %q", ct)
	}

	items := env.whIndex.List()
	if len(items) != 1 {
		t.Fatalf("indexed %d webhooks, want 1", len(items))
	}
	req := items[0]
	if req.Method != "POST" || req.Path != "/orders/42" || req.Query != "source=stripe" {
		t.Errorf("captured = %+v", req)
	}
	if req.Body != `{"id":42}` || req.BodySizeBytes != len(`{"id":42}`) {
		t.Errorf("body = %q size = %d", req.Body, req.BodySizeBytes)
	}
	if req.Headers["X-Custom"] != "yes" || req.ContentType != "application/json" || req.UserAgent != "tester/1.0" {
		t.Errorf("headers = %v content type = %q ua = %q", req.Headers, req.ContentType, req.UserAgent)
	}
	if req.Verification != nil {
		t.Errorf("no secret configured, verification should be nil")
	}
	if _, err := env.whStore.Load(req.ID); err != nil {
		t.Errorf("webhook not persisted: %v", err)
	}

	select {
	case evt := <-ch:
		if evt.Type != "webhook.received" || evt.Payload["path"] != "/orders/42" {
			t.Errorf("event = %+v", evt)
		}
	case <-time.After(time.Second):
		t.Fatalf("no webhook.received event")
	}

	// Every method is captured, and GET on a sub path is a real webhook.
	for _, method := range []string{http.MethodGet, http.MethodPut, http.MethodPatch, http.MethodDelete} {
		rec = env.do(t, method, "/webhooks/ping", nil)
		if rec.Code != 202 {
			t.Errorf("%s status = %d", method, rec.Code)
		}
	}
	if got := env.whIndex.MetricsSnapshot().TotalRequests; got != 5 {
		t.Errorf("total requests = %d, want 5", got)
	}

	// A bare GET on the root is the UI, never a capture. Without a UI it is 404.
	rec = env.do(t, http.MethodGet, "/webhooks/", nil)
	if rec.Code != http.StatusNotFound {
		t.Errorf("GET /webhooks/ status = %d", rec.Code)
	}
	if got := env.whIndex.MetricsSnapshot().TotalRequests; got != 5 {
		t.Errorf("root GET was captured, total = %d", got)
	}
}

func TestWebhookCatchAllDefaultResponseAndVerification(t *testing.T) {
	env := newEnv(t)
	if _, err := env.store.UpdateWebhook(config.WebhookConfig{VerificationSecret: "plain-secret"}); err != nil {
		t.Fatalf("UpdateWebhook: %v", err)
	}

	rec := env.do(t, http.MethodPost, "/webhooks/x", `{}`, "Webhook-Id", "m1", "Webhook-Timestamp", "1", "Webhook-Signature", "v1,bad")
	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d", rec.Code)
	}
	if rec.Body.String() != `{"status":"ok"}` {
		t.Errorf("default body = %s", rec.Body.String())
	}
	req := env.whIndex.List()[0]
	if req.Verification == nil || req.Verification.Valid || req.Verification.Error == "" {
		t.Errorf("verification = %+v", req.Verification)
	}
}

func TestWebhookCatchAllWithoutModule(t *testing.T) {
	env := newEnv(t)
	env.server.WebhookStore = nil
	env.router = env.server.buildRouter()
	rec := env.do(t, http.MethodPost, "/webhooks/x", `{}`)
	if rec.Code != http.StatusServiceUnavailable {
		t.Errorf("status = %d", rec.Code)
	}
	var errResp ErrorResponse
	decodeJSON(t, rec, &errResp)
	if errResp.Error == "" {
		t.Errorf("expected error message")
	}
}

func TestWebhookRequestsListGetSearchAndCleanup(t *testing.T) {
	env := newEnv(t)
	env.do(t, http.MethodPost, "/webhooks/orders/1", `a`)
	env.do(t, http.MethodGet, "/webhooks/orders/2", nil)
	env.do(t, http.MethodPost, "/webhooks/payments/9", `b`)

	type listResp struct {
		Items []webhook.Request `json:"items"`
		Total int               `json:"total"`
	}
	var list listResp

	rec := env.do(t, http.MethodGet, "/webhook/requests", nil)
	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d", rec.Code)
	}
	decodeJSON(t, rec, &list)
	if list.Total != 3 || len(list.Items) != 3 {
		t.Fatalf("list = %+v", list)
	}
	if list.Items[0].Path != "/payments/9" {
		t.Errorf("list should be newest first, got %s", list.Items[0].Path)
	}

	rec = env.do(t, http.MethodGet, "/webhook/requests?method=post", nil)
	decodeJSON(t, rec, &list)
	if list.Total != 2 {
		t.Errorf("method filter total = %d", list.Total)
	}
	rec = env.do(t, http.MethodGet, "/webhook/requests?path=orders", nil)
	decodeJSON(t, rec, &list)
	if list.Total != 2 {
		t.Errorf("path filter total = %d", list.Total)
	}
	rec = env.do(t, http.MethodGet, "/webhook/requests?path=orders&method=GET", nil)
	decodeJSON(t, rec, &list)
	if list.Total != 1 || list.Items[0].Path != "/orders/2" {
		t.Errorf("combined filter = %+v", list)
	}

	id := list.Items[0].ID
	rec = env.do(t, http.MethodGet, "/webhook/requests/"+id, nil)
	if rec.Code != http.StatusOK {
		t.Fatalf("get status = %d", rec.Code)
	}
	var single struct {
		Item webhook.Request `json:"item"`
	}
	decodeJSON(t, rec, &single)
	if single.Item.ID != id {
		t.Errorf("get returned %s", single.Item.ID)
	}
	rec = env.do(t, http.MethodGet, "/webhook/requests/nope", nil)
	if rec.Code != http.StatusNotFound {
		t.Errorf("unknown id status = %d", rec.Code)
	}

	rec = env.do(t, http.MethodPost, "/webhook/cleanup", nil)
	if rec.Code != http.StatusOK {
		t.Fatalf("cleanup status = %d", rec.Code)
	}
	var cleanup map[string]int
	decodeJSON(t, rec, &cleanup)
	if cleanup["deleted"] != 3 {
		t.Errorf("deleted = %d", cleanup["deleted"])
	}
	if len(env.whIndex.List()) != 0 {
		t.Errorf("index not reset")
	}
	stored, _ := env.whStore.List()
	if len(stored) != 0 {
		t.Errorf("store not emptied")
	}
}

func TestWebhookConfigEndpoints(t *testing.T) {
	env := newEnv(t)

	rec := env.do(t, http.MethodGet, "/webhook/config", nil)
	if rec.Code != http.StatusOK {
		t.Fatalf("GET status = %d", rec.Code)
	}
	var resp struct {
		Config config.WebhookConfig `json:"config"`
	}
	decodeJSON(t, rec, &resp)
	if resp.Config.Response.StatusCode != 200 {
		t.Errorf("default status code = %d", resp.Config.Response.StatusCode)
	}

	rec = env.do(t, http.MethodPut, "/webhook/config", map[string]interface{}{
		"forward":  map[string]interface{}{"enabled": true, "target_url": "http://up.test", "retry_count": 2},
		"response": map[string]interface{}{"status_code": 201, "body": "created"},
	})
	if rec.Code != http.StatusOK {
		t.Fatalf("PUT status = %d: %s", rec.Code, rec.Body.String())
	}
	decodeJSON(t, rec, &resp)
	if !resp.Config.Forward.Enabled || resp.Config.Forward.RetryCount != 2 || resp.Config.Forward.TimeoutSeconds != 30 {
		t.Errorf("forward = %+v", resp.Config.Forward)
	}
	if resp.Config.Response.StatusCode != 201 || resp.Config.Response.Body != "created" {
		t.Errorf("response = %+v", resp.Config.Response)
	}

	rec = env.do(t, http.MethodPut, "/webhook/config", "{")
	if rec.Code != http.StatusBadRequest {
		t.Errorf("invalid json status = %d", rec.Code)
	}
}

func TestWebhookReplayEndpoint(t *testing.T) {
	env := newEnv(t)
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusNoContent)
	}))
	defer upstream.Close()

	env.do(t, http.MethodPost, "/webhooks/evt", `{"x":1}`)
	id := env.whIndex.List()[0].ID

	rec := env.do(t, http.MethodPost, "/webhook/replay", map[string]string{"id": id, "url": upstream.URL})
	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d: %s", rec.Code, rec.Body.String())
	}
	var resp struct {
		Result webhook.ReplayResult `json:"result"`
	}
	decodeJSON(t, rec, &resp)
	if !resp.Result.Success || resp.Result.StatusCode != http.StatusNoContent {
		t.Errorf("result = %+v", resp.Result)
	}

	rec = env.do(t, http.MethodPost, "/webhook/replay", map[string]string{"id": "missing", "url": upstream.URL})
	if rec.Code != http.StatusBadRequest {
		t.Errorf("unknown id status = %d", rec.Code)
	}
	rec = env.do(t, http.MethodPost, "/webhook/replay", map[string]string{"id": id})
	if rec.Code != http.StatusBadRequest {
		t.Errorf("missing url status = %d", rec.Code)
	}
}

func TestKafkaAndRedisEndpointsWithoutClients(t *testing.T) {
	env := newEnv(t)

	unavailable := []struct {
		method, path string
		body         interface{}
	}{
		{http.MethodGet, "/kafka/brokers", nil},
		{http.MethodGet, "/kafka/topics", nil},
		{http.MethodPost, "/kafka/topics", map[string]string{"name": "t"}},
		{http.MethodGet, "/kafka/topics/t", nil},
		{http.MethodDelete, "/kafka/topics/t", nil},
		{http.MethodGet, "/kafka/topics/t/messages", nil},
		{http.MethodGet, "/kafka/topics/t/tail", nil},
		{http.MethodPost, "/kafka/topics/t/messages", map[string]string{"value": "v"}},
		{http.MethodGet, "/kafka/consumers", nil},
		{http.MethodGet, "/kafka/consumers/g", nil},
		{http.MethodPost, "/kafka/consumers/g/reset", map[string]string{"to": "earliest"}},
		{http.MethodGet, "/kafka/schemas", nil},
		{http.MethodGet, "/kafka/schemas/s", nil},
		{http.MethodPost, "/kafka/schemas/s", map[string]string{"schema": "{}"}},
		{http.MethodDelete, "/kafka/schemas/s", nil},
		{http.MethodPost, "/kafka/deserialize", map[string]string{"value": "AAAA"}},
		{http.MethodGet, "/redis/info", nil},
		{http.MethodGet, "/redis/channels", nil},
		{http.MethodPost, "/redis/publish", map[string]string{"channel": "c", "message": "m"}},
		{http.MethodGet, "/redis/subscribe/c", nil},
		{http.MethodGet, "/redis/subscribe", nil},
		{http.MethodGet, "/redis/keys", nil},
		{http.MethodGet, "/redis/databases", nil},
	}
	for _, tc := range unavailable {
		t.Run(tc.method+" "+tc.path, func(t *testing.T) {
			rec := env.do(t, tc.method, tc.path, tc.body)
			if rec.Code != http.StatusServiceUnavailable {
				t.Fatalf("status = %d, body = %s", rec.Code, rec.Body.String())
			}
			var errResp ErrorResponse
			decodeJSON(t, rec, &errResp)
			if !strings.Contains(errResp.Error, "not configured") {
				t.Errorf("error = %q", errResp.Error)
			}
		})
	}

	// Config reads succeed with defaults and report connected=false.
	for _, path := range []string{"/kafka/config", "/redis/config"} {
		rec := env.do(t, http.MethodGet, path, nil)
		if rec.Code != http.StatusOK {
			t.Errorf("%s status = %d", path, rec.Code)
			continue
		}
		var resp struct {
			Connected bool                   `json:"connected"`
			Config    map[string]interface{} `json:"config"`
		}
		decodeJSON(t, rec, &resp)
		if resp.Connected || resp.Config == nil {
			t.Errorf("%s = %+v", path, resp)
		}
	}

	// Config writes validate before touching any client.
	rec := env.do(t, http.MethodPut, "/kafka/config", map[string]interface{}{"brokers": []string{}})
	if rec.Code != http.StatusBadRequest {
		t.Errorf("kafka config without brokers status = %d", rec.Code)
	}
	rec = env.do(t, http.MethodPut, "/kafka/config", "{")
	if rec.Code != http.StatusBadRequest {
		t.Errorf("kafka config invalid json status = %d", rec.Code)
	}
	rec = env.do(t, http.MethodPut, "/redis/config", map[string]interface{}{"addr": ""})
	if rec.Code != http.StatusBadRequest {
		t.Errorf("redis config without addr status = %d", rec.Code)
	}
	rec = env.do(t, http.MethodPut, "/redis/config", "{")
	if rec.Code != http.StatusBadRequest {
		t.Errorf("redis config invalid json status = %d", rec.Code)
	}
}

func TestUIServing(t *testing.T) {
	env := newEnv(t)
	uiRoot := t.TempDir()
	files := map[string]string{
		"index.html":         "<h1>index</h1>",
		"kafka.html":         "<h1>kafka</h1>",
		"webhooks.html":      "<h1>webhooks</h1>",
		"assets/app.css":     "body{}",
		"nested/index.html":  "<h1>nested</h1>",
		"_next/static/x.js":  "console.log(1)",
		"webhooks/__next.js": "rsc",
	}
	for name, content := range files {
		full := filepath.Join(uiRoot, name)
		if err := os.MkdirAll(filepath.Dir(full), 0o755); err != nil {
			t.Fatalf("mkdir: %v", err)
		}
		if err := os.WriteFile(full, []byte(content), 0o644); err != nil {
			t.Fatalf("write %s: %v", name, err)
		}
	}
	env.server.UIRoot = uiRoot
	env.router = env.server.buildRouter()

	cases := []struct {
		path     string
		wantBody string
		wantCode int
	}{
		{"/", "<h1>index</h1>", 200},
		{"/kafka", "<h1>kafka</h1>", 200},
		{"/nested/", "<h1>nested</h1>", 200},
		{"/nested", "<h1>nested</h1>", 200},
		{"/assets/app.css", "body{}", 200},
		{"/unknown-route", "<h1>index</h1>", 200},
		{"/missing.png", "", 404},
		{"/webhooks/", "<h1>webhooks</h1>", 200},
		// Gin redirects to the registered trailing slash form.
		{"/webhooks", "", 301},
	}
	for _, tc := range cases {
		rec := env.do(t, http.MethodGet, tc.path, nil)
		if rec.Code != tc.wantCode {
			t.Errorf("%s status = %d, want %d", tc.path, rec.Code, tc.wantCode)
			continue
		}
		if tc.wantBody != "" && strings.TrimSpace(rec.Body.String()) != tc.wantBody {
			t.Errorf("%s body = %q, want %q", tc.path, rec.Body.String(), tc.wantBody)
		}
	}

	// Browser navigation to /emails serves the SPA instead of JSON.
	rec := env.do(t, http.MethodGet, "/emails", nil, "Accept", "text/html")
	if rec.Code != http.StatusOK || !strings.Contains(rec.Body.String(), "<h1>index</h1>") {
		t.Errorf("HTML /emails = %d %q", rec.Code, rec.Body.String())
	}

	// A POST to an unknown route is not a UI request.
	rec = env.do(t, http.MethodPost, "/unknown-route", nil)
	if rec.Code != http.StatusNotFound {
		t.Errorf("POST unknown route status = %d", rec.Code)
	}

	// The webhook RSC path serves the UI file rather than capturing.
	rec = env.do(t, http.MethodGet, "/webhooks/__next.js", nil)
	if rec.Code != http.StatusOK || rec.Body.String() != "rsc" {
		t.Errorf("RSC asset = %d %q", rec.Code, rec.Body.String())
	}
	if got := env.whIndex.MetricsSnapshot().TotalRequests; got != 0 {
		t.Errorf("UI requests were captured as webhooks: %d", got)
	}
}

func TestSanitizeUIPath(t *testing.T) {
	cases := map[string]string{
		"":             "/index.html",
		"/":            "/index.html",
		"/kafka":       "/kafka",
		"/kafka/":      "/kafka/index.html",
		"/../../x":     "/x",
		"/a/./b/../c":  "/a/c",
		"/x.html":      "/x.html",
		"/./":          "/index.html",
		"//double":     "/double",
		"/a/b/c.js":    "/a/b/c.js",
		"/trailing/..": "/index.html",
	}
	for in, want := range cases {
		if got := sanitizeUIPath(in); got != want {
			t.Errorf("sanitizeUIPath(%q) = %q, want %q", in, got, want)
		}
	}
}

func TestEventsStreamDeliversPublishedEvents(t *testing.T) {
	env := newEnv(t)
	srv := httptest.NewServer(env.router)
	defer srv.Close()

	resp, err := http.Get(srv.URL + "/events")
	if err != nil {
		t.Fatalf("GET /events: %v", err)
	}
	defer resp.Body.Close()
	if ct := resp.Header.Get("Content-Type"); ct != "text/event-stream" {
		t.Fatalf("content type = %q", ct)
	}

	// Give the handler a moment to subscribe before publishing.
	time.Sleep(50 * time.Millisecond)
	env.bus.Publish(events.Event{Type: "email.received", Payload: map[string]interface{}{"id": "abc"}})

	line := make(chan string, 1)
	go func() {
		buf := make([]byte, 4096)
		n, _ := resp.Body.Read(buf)
		line <- string(buf[:n])
	}()
	select {
	case got := <-line:
		if !strings.HasPrefix(got, "data: ") || !strings.Contains(got, `"type":"email.received"`) || !strings.Contains(got, `"id":"abc"`) {
			t.Errorf("stream chunk = %q", got)
		}
	case <-time.After(3 * time.Second):
		t.Fatalf("no event received on the stream")
	}
}

func TestCORSHeaders(t *testing.T) {
	env := newEnv(t)
	rec := env.do(t, http.MethodOptions, "/health", nil,
		"Origin", "http://localhost:3000",
		"Access-Control-Request-Method", "GET")
	if rec.Code != http.StatusNoContent {
		t.Errorf("preflight status = %d", rec.Code)
	}
	if got := rec.Header().Get("Access-Control-Allow-Origin"); got != "*" {
		t.Errorf("allow origin = %q", got)
	}

	env.server.Origins = []string{"http://allowed.test"}
	env.router = env.server.buildRouter()
	rec = env.do(t, http.MethodGet, "/health", nil, "Origin", "http://other.test")
	if rec.Code != http.StatusForbidden {
		t.Errorf("disallowed origin status = %d", rec.Code)
	}
	rec = env.do(t, http.MethodGet, "/health", nil, "Origin", "http://allowed.test")
	if rec.Code != http.StatusOK || rec.Header().Get("Access-Control-Allow-Origin") != "http://allowed.test" {
		t.Errorf("allowed origin = %d %q", rec.Code, rec.Header().Get("Access-Control-Allow-Origin"))
	}
}
