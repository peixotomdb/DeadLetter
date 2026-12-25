package httpapi

import (
	"net/http"

	"github.com/gin-gonic/gin"
)

type replayRequest struct {
	ID string `json:"id"`
}

// handleReplay serves POST /replay: re-sends one captured email through the configured replay target.
func (s *Server) handleReplay(c *gin.Context) {
	if s.ReplayService == nil {
		c.JSON(http.StatusServiceUnavailable, gin.H{"error": "replay service unavailable"})
		return
	}

	var req replayRequest
	if err := c.ShouldBindJSON(&req); err != nil || req.ID == "" {
		c.JSON(http.StatusBadRequest, gin.H{"error": "id is required"})
		return
	}

	result, err := s.ReplayService.Replay(c.Request.Context(), req.ID)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}

	c.JSON(http.StatusOK, gin.H{"result": result})
}
