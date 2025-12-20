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

func (s *Server) handleGetReplayConfig(c *gin.Context) {
	if s.ConfigStore == nil {
		c.JSON(http.StatusOK, gin.H{"config": config.DefaultReplayConfig()})
		return
	}

	c.JSON(http.StatusOK, gin.H{"config": s.ConfigStore.Replay()})
}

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
