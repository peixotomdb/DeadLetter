package httpapi

import (
	"net/http"

	"github.com/gin-gonic/gin"
	"github.com/peixotomdb/deadletter/internal/storage"
)

func (s *Server) handleListEmails(c *gin.Context) {
	metas, err := s.Saver.ListMetadata()
	if err != nil {
		s.respondError(c, http.StatusInternalServerError, err)
		return
	}

	c.JSON(http.StatusOK, EmailListResponse{Items: metas})
}

func (s *Server) handleGetEmail(c *gin.Context) {
	id := c.Param("id")
	if id == "" {
		c.AbortWithStatus(http.StatusNotFound)
		return
	}

	meta, err := s.Saver.LoadMetadata(id)
	if err != nil {
		s.mapStorageError(c, err)
		return
	}

	c.JSON(http.StatusOK, EmailResponse{Item: meta})
}

func (s *Server) handleGetEmailRaw(c *gin.Context) {
	id := c.Param("id")
	if id == "" {
		c.AbortWithStatus(http.StatusNotFound)
		return
	}

	raw, err := s.Saver.ReadRaw(id)
	if err != nil {
		s.mapStorageError(c, err)
		return
	}

	c.Data(http.StatusOK, "message/rfc822", raw)
}

func (s *Server) mapStorageError(c *gin.Context, err error) {
	if err == nil {
		return
	}
	if err == storage.ErrNotFound {
		c.AbortWithStatusJSON(http.StatusNotFound, ErrorResponse{Error: "email not found"})
		return
	}
	s.respondError(c, http.StatusInternalServerError, err)
}

func (s *Server) respondError(c *gin.Context, status int, err error) {
	s.Logger.Printf("[deadletter] http error: %v", err)
	c.AbortWithStatusJSON(status, ErrorResponse{Error: http.StatusText(status)})
}
