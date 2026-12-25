package httpapi

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"path/filepath"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/peixotomdb/deadletter/internal/config"
	"github.com/peixotomdb/deadletter/internal/events"
	"github.com/peixotomdb/deadletter/internal/webhook"
)

// --- Catch-all: capture any request to /webhooks/** ---

// handleWebhookCatchAll serves ANY /webhooks/*path: captures the request, verifies its signature when a secret is set, optionally forwards it, and answers with the configured response.
func (s *Server) handleWebhookCatchAll(c *gin.Context) {
	if s.WebhookStore == nil || s.WebhookIndex == nil {
		c.JSON(http.StatusServiceUnavailable, ErrorResponse{Error: "webhook module not configured"})
		return
	}

	// A bare GET on /webhooks or /webhooks/ is always the UI/prefetch, never a
	// real webhook — we never want that captured as noise.
	if c.Request.Method == http.MethodGet {
		rawPath := strings.TrimPrefix(c.Request.URL.Path, "/webhooks")
		if rawPath == "" || rawPath == "/" {
			for _, name := range []string{"webhooks.html", "webhook.html"} {
				if s.serveUIFile(c, name) {
					return
				}
			}
			c.AbortWithStatus(http.StatusNotFound)
			return
		}
		// Next.js RSC requests: _rsc query param, or __next.* files, or RSC header
		if rawPath != "" && rawPath != "/" {
			isRSC := c.Query("_rsc") != "" || c.GetHeader("Rsc") != ""
			isNextAsset := strings.Contains(rawPath, "/__next.")
			if isRSC || isNextAsset {
				subPath := strings.TrimPrefix(rawPath, "/")
				if s.serveUIFile(c, filepath.Join("webhooks", subPath)) {
					return
				}
			}
		}
	}

	// Read body
	bodyBytes, err := io.ReadAll(c.Request.Body)
	if err != nil {
		c.JSON(http.StatusBadRequest, ErrorResponse{Error: "failed to read body"})
		return
	}

	// Capture path relative to /webhooks
	fullPath := c.Request.URL.Path
	webhookPath := strings.TrimPrefix(fullPath, "/webhooks")
	if webhookPath == "" {
		webhookPath = "/"
	}

	// Extract headers
	headers := make(map[string]string, len(c.Request.Header))
	for k, vals := range c.Request.Header {
		headers[k] = strings.Join(vals, ", ")
	}

	now := time.Now().UTC()
	id := fmt.Sprintf("wh-%s-%d", now.Format("150405"), now.UnixNano())

	req := &webhook.Request{
		ID:            id,
		ReceivedAt:    now,
		Method:        c.Request.Method,
		Path:          webhookPath,
		Query:         c.Request.URL.RawQuery,
		Headers:       headers,
		ContentType:   c.ContentType(),
		Body:          string(bodyBytes),
		BodySizeBytes: len(bodyBytes),
		RemoteAddr:    c.ClientIP(),
		UserAgent:     c.Request.UserAgent(),
		State: webhook.RequestState{
			IndexedAt: now,
		},
	}

	// Standard Webhooks signature verification
	if s.ConfigStore != nil {
		secret := s.ConfigStore.Webhook().VerificationSecret
		if secret != "" {
			req.Verification = webhook.VerifyStandardWebhook(secret, headers, string(bodyBytes))
		}
	}

	// Persist and index
	if err := s.WebhookStore.Save(req); err != nil {
		s.Logger.Printf("[deadletter] webhook save error: %v", err)
		c.JSON(http.StatusInternalServerError, ErrorResponse{Error: "failed to store webhook"})
		return
	}
	s.WebhookIndex.Add(req)

	// Publish SSE event
	if s.Events != nil {
		s.Events.Publish(events.Event{
			Type:      "webhook.received",
			Timestamp: now,
			Payload: map[string]interface{}{
				"id":     id,
				"method": req.Method,
				"path":   req.Path,
				"source": req.RemoteAddr,
			},
		})
	}

	// Forward if configured
	if s.WebhookForwarder != nil && s.ConfigStore != nil {
		cfg := s.ConfigStore.Webhook()
		fwdCfg := webhook.ForwardConfig{
			Enabled:        cfg.Forward.Enabled,
			TargetURL:      cfg.Forward.TargetURL,
			TimeoutSeconds: cfg.Forward.TimeoutSeconds,
			RetryCount:     cfg.Forward.RetryCount,
			RetryDelayMs:   cfg.Forward.RetryDelayMs,
		}
		if fwdCfg.Enabled && fwdCfg.TargetURL != "" {
			go func() {
				result := s.WebhookForwarder.Forward(context.Background(), req, fwdCfg)
				if result != nil {
					req.ForwardResult = result
					_ = s.WebhookStore.UpdateState(req)
				}
			}()
		}
	}

	// Respond to sender
	var cfg config.WebhookConfig
	if s.ConfigStore != nil {
		cfg = s.ConfigStore.Webhook()
	} else {
		cfg = config.DefaultWebhookConfig()
	}
	statusCode := cfg.Response.StatusCode
	if statusCode == 0 {
		statusCode = 200
	}
	body := cfg.Response.Body
	if body == "" {
		body = `{"status":"ok"}`
	}
	c.Data(statusCode, "application/json", []byte(body))
}

// --- API: List webhooks ---

// handleListWebhooks serves GET /webhook/requests: lists captured webhooks with optional search.
func (s *Server) handleListWebhooks(c *gin.Context) {
	if s.WebhookIndex == nil {
		c.JSON(http.StatusServiceUnavailable, ErrorResponse{Error: "webhook module not configured"})
		return
	}
	items := s.WebhookIndex.List()

	// Optional filters
	method := strings.ToUpper(c.Query("method"))
	pathFilter := c.Query("path")

	var filtered []*webhook.Request
	for _, req := range items {
		if method != "" && req.Method != method {
			continue
		}
		if pathFilter != "" && !strings.Contains(req.Path, pathFilter) {
			continue
		}
		filtered = append(filtered, req)
	}

	c.JSON(http.StatusOK, gin.H{"items": filtered, "total": len(filtered)})
}

// --- API: Get single webhook ---

// handleGetWebhook serves GET /webhook/requests/:id: returns one captured webhook.
func (s *Server) handleGetWebhook(c *gin.Context) {
	if s.WebhookIndex == nil {
		c.JSON(http.StatusServiceUnavailable, ErrorResponse{Error: "webhook module not configured"})
		return
	}
	id := c.Param("id")
	req, ok := s.WebhookIndex.Get(id)
	if !ok {
		c.JSON(http.StatusNotFound, ErrorResponse{Error: "webhook not found"})
		return
	}
	c.JSON(http.StatusOK, gin.H{"item": req})
}

// --- API: Replay webhook ---

type webhookReplayRequest struct {
	ID  string `json:"id" binding:"required"`
	URL string `json:"url" binding:"required"`
}

// handleReplayWebhook serves POST /webhook/replay: re-sends a captured webhook to the configured upstream.
func (s *Server) handleReplayWebhook(c *gin.Context) {
	if s.WebhookForwarder == nil {
		c.JSON(http.StatusServiceUnavailable, ErrorResponse{Error: "webhook module not configured"})
		return
	}

	var payload webhookReplayRequest
	if err := c.ShouldBindJSON(&payload); err != nil {
		c.JSON(http.StatusBadRequest, ErrorResponse{Error: err.Error()})
		return
	}

	result, err := s.WebhookForwarder.Replay(c.Request.Context(), payload.ID, payload.URL)
	if err != nil {
		c.JSON(http.StatusBadRequest, ErrorResponse{Error: err.Error()})
		return
	}

	c.JSON(http.StatusOK, gin.H{"result": result})
}

// --- API: Webhook config ---

// handleGetWebhookConfig serves GET /webhook/config: returns forward, response and verification settings.
func (s *Server) handleGetWebhookConfig(c *gin.Context) {
	if s.ConfigStore == nil {
		c.JSON(http.StatusOK, gin.H{"config": config.DefaultWebhookConfig()})
		return
	}
	cfg := s.ConfigStore.Webhook()
	metrics := webhook.Metrics{}
	if s.WebhookIndex != nil {
		metrics = s.WebhookIndex.MetricsSnapshot()
	}
	c.JSON(http.StatusOK, gin.H{"config": cfg, "metrics": metrics})
}

// handleUpdateWebhookConfig serves PUT /webhook/config: validates and persists webhook settings.
func (s *Server) handleUpdateWebhookConfig(c *gin.Context) {
	if s.ConfigStore == nil {
		c.JSON(http.StatusInternalServerError, ErrorResponse{Error: "config store unavailable"})
		return
	}

	var payload config.WebhookConfig
	if err := c.ShouldBindJSON(&payload); err != nil {
		c.JSON(http.StatusBadRequest, ErrorResponse{Error: err.Error()})
		return
	}

	updated, err := s.ConfigStore.UpdateWebhook(payload)
	if err != nil {
		c.JSON(http.StatusBadRequest, ErrorResponse{Error: err.Error()})
		return
	}

	c.JSON(http.StatusOK, gin.H{"config": updated})
}

// --- API: Cleanup webhooks ---

// handleCleanupWebhooks serves POST /webhook/cleanup: deletes captured webhooks.
func (s *Server) handleCleanupWebhooks(c *gin.Context) {
	if s.WebhookStore == nil || s.WebhookIndex == nil {
		c.JSON(http.StatusServiceUnavailable, ErrorResponse{Error: "webhook module not configured"})
		return
	}

	count, err := s.WebhookStore.CleanupAll()
	if err != nil {
		s.respondError(c, http.StatusInternalServerError, err)
		return
	}

	s.WebhookIndex.Reset()

	if s.Events != nil {
		s.Events.Publish(events.Event{
			Type:      "webhook.cleanup",
			Timestamp: time.Now().UTC(),
			Payload:   map[string]interface{}{"deleted": count},
		})
	}

	c.JSON(http.StatusOK, gin.H{"deleted": count})
}

// --- API: Webhook SSE live stream ---

// handleWebhookEvents serves GET /webhook/events: streams webhook events over SSE.
func (s *Server) handleWebhookEvents(c *gin.Context) {
	if s.Events == nil {
		c.Status(http.StatusNotFound)
		return
	}

	flusher, ok := c.Writer.(http.Flusher)
	if !ok {
		c.Status(http.StatusInternalServerError)
		return
	}

	c.Writer.Header().Set("Content-Type", "text/event-stream")
	c.Writer.Header().Set("Cache-Control", "no-cache")
	c.Writer.Header().Set("Connection", "keep-alive")
	c.Writer.WriteHeader(http.StatusOK)
	flusher.Flush()

	ch, unsubscribe := s.Events.Subscribe()
	defer unsubscribe()

	notify := c.Request.Context().Done()

	for {
		select {
		case <-notify:
			return
		case evt, ok := <-ch:
			if !ok {
				return
			}
			if !strings.HasPrefix(evt.Type, "webhook.") {
				continue
			}
			payload, err := json.Marshal(evt)
			if err != nil {
				continue
			}
			c.Writer.Write([]byte("data: "))
			c.Writer.Write(payload)
			c.Writer.Write([]byte("\n\n"))
			flusher.Flush()
		}
	}
}
