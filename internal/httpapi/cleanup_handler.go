package httpapi

import (
	"net/http"

	"github.com/gin-gonic/gin"
	"github.com/peixotomdb/deadletter/internal/retention"
)

// handleRunCleanup serves POST /retention/cleanup: deletes emails older than the retention window.
func (s *Server) handleRunCleanup(c *gin.Context) {
	scope := retention.ParseCleanupScope(c.DefaultQuery("scope", string(retention.CleanupScopeRetention)))
	s.runCleanup(c, scope)
}

// handleRunCleanupAll serves POST /retention/cleanup/all: deletes every captured email.
func (s *Server) handleRunCleanupAll(c *gin.Context) {
	s.runCleanup(c, retention.CleanupScopeAll)
}

func (s *Server) runCleanup(c *gin.Context, scope retention.CleanupScope) {
	if s.Retention == nil {
		c.JSON(http.StatusServiceUnavailable, gin.H{"error": "retention manager unavailable"})
		return
	}
	summary, err := s.Retention.Run(c.Request.Context(), scope)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, gin.H{"summary": summary})
}
