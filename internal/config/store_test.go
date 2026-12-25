package config

import (
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestNewStoreUsesDefaultsWhenFileMissing(t *testing.T) {
	path := filepath.Join(t.TempDir(), "nested", "config.json")
	store, err := NewStore(path)
	if err != nil {
		t.Fatalf("NewStore: %v", err)
	}
	if got, want := store.Replay(), DefaultReplayConfig(); got != want {
		t.Errorf("replay = %+v, want %+v", got, want)
	}
	if got, want := store.Retention(), DefaultRetentionConfig(); got != want {
		t.Errorf("retention = %+v, want %+v", got, want)
	}
	if got := store.Webhook(); got.Response.StatusCode != 200 {
		t.Errorf("webhook response status should fall back to 200, got %d", got.Response.StatusCode)
	}
	if _, err := os.Stat(path); !os.IsNotExist(err) {
		t.Errorf("NewStore must not create the file on its own, stat err = %v", err)
	}
}

func TestNewStoreRejectsInvalidJSON(t *testing.T) {
	path := filepath.Join(t.TempDir(), "config.json")
	if err := os.WriteFile(path, []byte("{not json"), 0o644); err != nil {
		t.Fatalf("write: %v", err)
	}
	if _, err := NewStore(path); err == nil || !strings.Contains(err.Error(), "parse config") {
		t.Fatalf("expected a parse error, got %v", err)
	}
}

func TestStoreSaveLoadRoundTrip(t *testing.T) {
	path := filepath.Join(t.TempDir(), "config.json")
	store, err := NewStore(path)
	if err != nil {
		t.Fatalf("NewStore: %v", err)
	}

	replay := ReplayConfig{Enabled: true, Host: "mail.example.test", Port: 2525, HELONickname: "tester", TimeoutSeconds: 7}
	if _, err := store.UpdateReplay(replay); err != nil {
		t.Fatalf("UpdateReplay: %v", err)
	}
	if _, err := store.UpdateRetention(RetentionConfig{Days: 2}); err != nil {
		t.Fatalf("UpdateRetention: %v", err)
	}
	webhook := WebhookConfig{
		Forward:            WebhookForwardConfig{Enabled: true, TargetURL: "https://upstream.test", TimeoutSeconds: 5, RetryCount: 2, RetryDelayMs: 50},
		Response:           WebhookResponseConfig{StatusCode: 202, Body: `{"queued":true}`},
		VerificationSecret: "secret",
	}
	if _, err := store.UpdateWebhook(webhook); err != nil {
		t.Fatalf("UpdateWebhook: %v", err)
	}
	store.UpdateKafka(map[string]interface{}{"brokers": []string{"k1:9092", "k2:9092"}, "schema_registry_url": "http://sr.test"})
	store.UpdateRedis(map[string]interface{}{"addr": "redis.test:6379", "db": 3})

	reloaded, err := NewStore(path)
	if err != nil {
		t.Fatalf("NewStore (reload): %v", err)
	}
	if got := reloaded.Replay(); got != replay {
		t.Errorf("replay = %+v, want %+v", got, replay)
	}
	if got := reloaded.Retention(); got.Minutes != 2*24*60 || got.Days != 0 {
		t.Errorf("retention = %+v, want 2880 minutes and days normalised to 0", got)
	}
	if got := reloaded.Webhook(); got != webhook {
		t.Errorf("webhook = %+v, want %+v", got, webhook)
	}
	if got := reloaded.Kafka(); len(got.Brokers) != 2 || got.SchemaRegistryURL != "http://sr.test" {
		t.Errorf("kafka = %+v", got)
	}
	if got := reloaded.Redis(); got.Addr != "redis.test:6379" || got.DB != 3 {
		t.Errorf("redis = %+v", got)
	}
}

func TestStorePersistIsAtomic(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "config.json")
	store, err := NewStore(path)
	if err != nil {
		t.Fatalf("NewStore: %v", err)
	}
	for i := 0; i < 5; i++ {
		if _, err := store.UpdateRetention(RetentionConfig{Minutes: 10 + i}); err != nil {
			t.Fatalf("UpdateRetention %d: %v", i, err)
		}
	}

	entries, err := os.ReadDir(dir)
	if err != nil {
		t.Fatalf("ReadDir: %v", err)
	}
	if len(entries) != 1 || entries[0].Name() != "config.json" {
		names := make([]string, 0, len(entries))
		for _, e := range entries {
			names = append(names, e.Name())
		}
		t.Fatalf("expected only config.json after saving, found %v", names)
	}

	data, err := os.ReadFile(path)
	if err != nil {
		t.Fatalf("ReadFile: %v", err)
	}
	var onDisk Settings
	if err := json.Unmarshal(data, &onDisk); err != nil {
		t.Fatalf("config on disk is not valid JSON: %v", err)
	}
	if onDisk.Retention.Minutes != 14 {
		t.Errorf("retention minutes on disk = %d, want 14", onDisk.Retention.Minutes)
	}
	info, err := os.Stat(path)
	if err != nil {
		t.Fatalf("Stat: %v", err)
	}
	if perm := info.Mode().Perm(); perm != 0o644 {
		t.Errorf("config permissions = %o, want 644", perm)
	}
}

func TestStoreWithoutPathDoesNotPersist(t *testing.T) {
	store, err := NewStore("")
	if err != nil {
		t.Fatalf("NewStore: %v", err)
	}
	updated, err := store.UpdateRetention(RetentionConfig{Minutes: 5})
	if err != nil {
		t.Fatalf("UpdateRetention: %v", err)
	}
	if updated.Minutes != 5 || store.Retention().Minutes != 5 {
		t.Errorf("in-memory update lost: %+v", store.Retention())
	}
}

func TestUpdateReplayValidation(t *testing.T) {
	store, _ := NewStore("")
	base := DefaultReplayConfig()

	cases := []struct {
		name    string
		mutate  func(cfg *ReplayConfig)
		wantErr string
	}{
		{name: "valid", mutate: func(cfg *ReplayConfig) {}},
		{name: "empty host", mutate: func(cfg *ReplayConfig) { cfg.Host = "" }, wantErr: "host"},
		{name: "port zero", mutate: func(cfg *ReplayConfig) { cfg.Port = 0 }, wantErr: "port"},
		{name: "port too large", mutate: func(cfg *ReplayConfig) { cfg.Port = 70000 }, wantErr: "port"},
		{name: "empty helo", mutate: func(cfg *ReplayConfig) { cfg.HELONickname = "" }, wantErr: "helo"},
		{name: "zero timeout", mutate: func(cfg *ReplayConfig) { cfg.TimeoutSeconds = 0 }, wantErr: "timeout"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			cfg := base
			tc.mutate(&cfg)
			_, err := store.UpdateReplay(cfg)
			if tc.wantErr == "" {
				if err != nil {
					t.Fatalf("unexpected error: %v", err)
				}
				return
			}
			if err == nil || !strings.Contains(err.Error(), tc.wantErr) {
				t.Fatalf("error = %v, want it to mention %q", err, tc.wantErr)
			}
		})
	}
}

func TestUpdateRetentionValidationAndNormalisation(t *testing.T) {
	store, _ := NewStore("")

	cases := []struct {
		name        string
		in          RetentionConfig
		wantMinutes int
		wantErr     string
	}{
		{name: "minutes", in: RetentionConfig{Minutes: 90}, wantMinutes: 90},
		{name: "days converted", in: RetentionConfig{Days: 1}, wantMinutes: 24 * 60},
		{name: "minutes win over days", in: RetentionConfig{Minutes: 30, Days: 5}, wantMinutes: 30},
		{name: "zero falls back to default", in: RetentionConfig{}, wantMinutes: DefaultRetentionConfig().Minutes},
		{name: "max allowed", in: RetentionConfig{Days: 365}, wantMinutes: maxRetentionMinutes},
		// normalizeRetention runs before validation and clamps to the maximum,
		// so anything over a year is silently capped rather than rejected.
		{name: "over a year clamped", in: RetentionConfig{Days: 366}, wantMinutes: maxRetentionMinutes},
		{name: "negative minutes falls back to default", in: RetentionConfig{Minutes: -5}, wantMinutes: DefaultRetentionConfig().Minutes},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			got, err := store.UpdateRetention(tc.in)
			if tc.wantErr != "" {
				if err == nil || !strings.Contains(err.Error(), tc.wantErr) {
					t.Fatalf("error = %v, want %q", err, tc.wantErr)
				}
				return
			}
			if err != nil {
				t.Fatalf("unexpected error: %v", err)
			}
			if got.Minutes != tc.wantMinutes || got.Days != 0 {
				t.Errorf("got %+v, want minutes=%d days=0", got, tc.wantMinutes)
			}
		})
	}
}

func TestUpdateWebhookAppliesDefaults(t *testing.T) {
	store, _ := NewStore("")
	got, err := store.UpdateWebhook(WebhookConfig{
		Forward:  WebhookForwardConfig{Enabled: true, TargetURL: "http://x.test", TimeoutSeconds: 0, RetryDelayMs: -1},
		Response: WebhookResponseConfig{StatusCode: 999},
	})
	if err != nil {
		t.Fatalf("UpdateWebhook: %v", err)
	}
	if got.Response.StatusCode != 200 {
		t.Errorf("status code = %d, want 200 for out-of-range input", got.Response.StatusCode)
	}
	if got.Forward.TimeoutSeconds != 30 {
		t.Errorf("timeout = %d, want 30", got.Forward.TimeoutSeconds)
	}
	if got.Forward.RetryDelayMs != 1000 {
		t.Errorf("retry delay = %d, want 1000", got.Forward.RetryDelayMs)
	}
	if got.Forward.Enabled != true || got.Forward.TargetURL != "http://x.test" {
		t.Errorf("forward settings lost: %+v", got.Forward)
	}
}

func TestDefaultWebhookConfig(t *testing.T) {
	cfg := DefaultWebhookConfig()
	if cfg.Forward.Enabled || cfg.Forward.TimeoutSeconds != 30 || cfg.Forward.RetryDelayMs != 1000 {
		t.Errorf("forward defaults = %+v", cfg.Forward)
	}
	if cfg.Response.StatusCode != 200 || cfg.Response.Body != `{"status":"ok"}` {
		t.Errorf("response defaults = %+v", cfg.Response)
	}
}

func TestUpdateKafkaIgnoresUnmarshalableInput(t *testing.T) {
	store, _ := NewStore("")
	store.UpdateKafka(map[string]interface{}{"brokers": []string{"k:9092"}})
	// A channel cannot be marshalled to JSON, so the previous value survives.
	store.UpdateKafka(make(chan int))
	if got := store.Kafka(); len(got.Brokers) != 1 || got.Brokers[0] != "k:9092" {
		t.Errorf("kafka = %+v", got)
	}
}
