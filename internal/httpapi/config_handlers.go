package httpapi

import (
	"net/http"

	"github.com/gin-gonic/gin"
	"github.com/peixotomdb/deadletter/internal/config"
)

type replayConfigRequest struct {
	Enabled        *bool  `json:"enabled"`
	Host           string `json:"host"`
	Port           int    `json:"port"`
	HELONickname   string `json:"helo"`
	TimeoutSeconds int    `json:"timeout_seconds"`
}

// handleGetReplayConfig serves GET /config/replay: returns the SMTP replay target settings.
func (s *Server) handleGetReplayConfig(c *gin.Context) {
	if s.ConfigStore == nil {
		c.JSON(http.StatusOK, gin.H{"config": config.DefaultReplayConfig()})
		return
	}

	c.JSON(http.StatusOK, gin.H{"config": s.ConfigStore.Replay()})
}

// handleUpdateReplayConfig serves PUT /config/replay: validates and persists the SMTP replay target settings.
func (s *Server) handleUpdateReplayConfig(c *gin.Context) {
	if s.ConfigStore == nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "config store unavailable"})
		return
	}

	var payload replayConfigRequest
	if err := c.ShouldBindJSON(&payload); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}

	current := s.ConfigStore.Replay()

	cfg := config.ReplayConfig{
		Enabled:        current.Enabled,
		Host:           current.Host,
		Port:           current.Port,
		HELONickname:   current.HELONickname,
		TimeoutSeconds: current.TimeoutSeconds,
	}

	if payload.Enabled != nil {
		cfg.Enabled = *payload.Enabled
	}
	if payload.Host != "" {
		cfg.Host = payload.Host
	}
	if payload.Port != 0 {
		cfg.Port = payload.Port
	}
	if payload.HELONickname != "" {
		cfg.HELONickname = payload.HELONickname
	}
	if payload.TimeoutSeconds != 0 {
		cfg.TimeoutSeconds = payload.TimeoutSeconds
	}

	updated, err := s.ConfigStore.UpdateReplay(cfg)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}

	c.JSON(http.StatusOK, gin.H{"config": updated})
}

type retentionConfigRequest struct {
	Minutes *int `json:"minutes"`
	Days    *int `json:"days"`
}

// handleGetRetentionConfig serves GET /config/retention: returns the retention window.
func (s *Server) handleGetRetentionConfig(c *gin.Context) {
	if s.ConfigStore == nil {
		c.JSON(http.StatusOK, gin.H{"config": config.DefaultRetentionConfig()})
		return
	}
	c.JSON(http.StatusOK, gin.H{"config": s.ConfigStore.Retention()})
}

// handleUpdateRetentionConfig serves PUT /config/retention: validates and persists the retention window.
func (s *Server) handleUpdateRetentionConfig(c *gin.Context) {
	if s.ConfigStore == nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "config store unavailable"})
		return
	}
	var payload retentionConfigRequest
	if err := c.ShouldBindJSON(&payload); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "invalid payload"})
		return
	}
	var minutes int
	if payload.Minutes != nil {
		minutes = *payload.Minutes
	}
	if minutes <= 0 && payload.Days != nil {
		minutes = *payload.Days * 24 * 60
	}
	if minutes <= 0 {
		c.JSON(http.StatusBadRequest, gin.H{"error": "minutes or days must be provided"})
		return
	}
	cfg := config.RetentionConfig{Minutes: minutes}
	updated, err := s.ConfigStore.UpdateRetention(cfg)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, gin.H{"config": updated})
}
