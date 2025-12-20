package httpapi

import (
	"net/http"
	"os"

	"github.com/gin-gonic/gin"
)

func (s *Server) handleListEmails(c *gin.Context) {
	items := s.Index.List()
	c.JSON(http.StatusOK, EmailListResponse{Items: items})
}

func (s *Server) handleGetEmail(c *gin.Context) {
	id := c.Param("id")
	if id == "" {
		c.AbortWithStatus(http.StatusNotFound)
		return
	}

	if email, ok := s.Index.Get(id); ok {
		c.JSON(http.StatusOK, EmailResponse{Item: email})
		return
	}

	c.AbortWithStatusJSON(http.StatusNotFound, ErrorResponse{Error: "email not found"})
}

func (s *Server) handleGetEmailRaw(c *gin.Context) {
	id := c.Param("id")
	if id == "" {
		c.AbortWithStatus(http.StatusNotFound)
		return
	}

	email, ok := s.Index.Get(id)
	if !ok {
		c.AbortWithStatusJSON(http.StatusNotFound, ErrorResponse{Error: "email not found"})
		return
	}

	raw, err := os.ReadFile(email.Immutable.Paths.RawPath)
	if err != nil {
		s.respondError(c, http.StatusInternalServerError, err)
		return
	}

	c.Data(http.StatusOK, "message/rfc822", raw)
}

func (s *Server) respondError(c *gin.Context, status int, err error) {
	s.Logger.Printf("[deadletter] http error: %v", err)
	c.AbortWithStatusJSON(status, ErrorResponse{Error: http.StatusText(status)})
}
