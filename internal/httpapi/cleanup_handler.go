package httpapi

import (
	"net/http"

	"github.com/gin-gonic/gin"
)

func (s *Server) handleRunCleanup(c *gin.Context) {
	if s.Retention == nil {
		c.JSON(http.StatusServiceUnavailable, gin.H{"error": "retention manager unavailable"})
		return
	}
	summary, err := s.Retention.Run(c.Request.Context())
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, gin.H{"summary": summary})
}
