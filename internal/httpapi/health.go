package httpapi

import (
	"net/http"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/peixotomdb/deadletter/internal/config"
	"github.com/peixotomdb/deadletter/internal/storage"
	"github.com/peixotomdb/deadletter/internal/webhook"
)

type healthResponse struct {
	Version       string            `json:"version"`
	UptimeSeconds int64             `json:"uptime_seconds"`
	Metrics       storage.Metrics   `json:"metrics"`
	Timeline      []string          `json:"timeline"`
	SMTP          componentStatus   `json:"smtp"`
	HTTP          componentStatus   `json:"http"`
	Storage       storageStatus     `json:"storage"`
	Replay        replayHealthInfo  `json:"replay"`
	Retention     retentionInfo     `json:"retention"`
	Webhooks      webhookHealthInfo `json:"webhooks"`
}

type webhookHealthInfo struct {
	Metrics webhook.Metrics `json:"metrics"`
	// Only what a status page needs. /health is unauthenticated and polled by
	// the UI, so the verification secret and the forward target URL (which can
	// carry credentials or tokens) are never here; the settings editor reads
	// the full config through /webhook/config.
	Config webhookHealthConfig `json:"config"`
}

type webhookHealthConfig struct {
	ForwardEnabled         bool `json:"forward_enabled"`
	ForwardTimeoutSeconds  int  `json:"forward_timeout_seconds"`
	ForwardRetryCount      int  `json:"forward_retry_count"`
	ResponseStatusCode     int  `json:"response_status_code"`
	VerificationConfigured bool `json:"verification_configured"`
}

// webhookHealth reduces the webhook config to its non-sensitive status fields.
func webhookHealth(cfg config.WebhookConfig) webhookHealthConfig {
	return webhookHealthConfig{
		ForwardEnabled:         cfg.Forward.Enabled,
		ForwardTimeoutSeconds:  cfg.Forward.TimeoutSeconds,
		ForwardRetryCount:      cfg.Forward.RetryCount,
		ResponseStatusCode:     cfg.Response.StatusCode,
		VerificationConfigured: cfg.VerificationSecret != "",
	}
}

type componentStatus struct {
	Addr   string `json:"addr"`
	Status string `json:"status"`
}

type storageStatus struct {
	DataDir string `json:"data_dir"`
}

type replayHealthInfo struct {
	Config config.ReplayConfig `json:"config"`
}

type retentionInfo struct {
	Config config.RetentionConfig `json:"config"`
}

// handleHealth serves GET /health: reports version, uptime, listener status and capture metrics.
func (s *Server) handleHealth(c *gin.Context) {
	metrics := storage.Metrics{}
	timeline := []string{}
	if s.Index != nil {
		metrics = s.Index.MetricsSnapshot()
		timeline = s.Index.TimelineEvents()
	}
	uptime := int64(time.Since(s.StartedAt).Seconds())
	resp := healthResponse{
		Version:       s.Version,
		UptimeSeconds: uptime,
		Metrics:       metrics,
		Timeline:      timeline,
		SMTP: componentStatus{
			Addr:   s.SMTPAddr,
			Status: "listening",
		},
		HTTP: componentStatus{
			Addr:   s.Addr,
			Status: "listening",
		},
		Storage: storageStatus{
			DataDir: s.DataDir,
		},
	}

	if s.ConfigStore != nil {
		resp.Replay.Config = s.ConfigStore.Replay()
		resp.Retention.Config = s.ConfigStore.Retention()
		resp.Webhooks.Config = webhookHealth(s.ConfigStore.Webhook())
	} else {
		resp.Replay.Config = config.DefaultReplayConfig()
		resp.Retention.Config = config.DefaultRetentionConfig()
		resp.Webhooks.Config = webhookHealth(config.DefaultWebhookConfig())
	}
	if s.WebhookIndex != nil {
		resp.Webhooks.Metrics = s.WebhookIndex.MetricsSnapshot()
	}

	c.JSON(http.StatusOK, resp)
}
