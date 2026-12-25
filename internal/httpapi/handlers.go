package httpapi

import (
	"mime"
	"net/http"
	"os"

	"github.com/gin-gonic/gin"
	"github.com/peixotomdb/deadletter/internal/storage"
)

// handleListEmails serves GET /emails: lists captured emails, newest first.
func (s *Server) handleListEmails(c *gin.Context) {
	if wantsHTML(c) {
		s.serveUI(c)
		return
	}
	items := s.Index.List()
	records := make([]EmailRecord, len(items))
	for i, email := range items {
		records[i] = s.toEmailRecord(email, false)
	}
	c.JSON(http.StatusOK, EmailListResponse{Items: records})
}

// handleGetEmail serves GET /emails/:id: returns metadata, state and the parsed body of one email.
func (s *Server) handleGetEmail(c *gin.Context) {
	id := c.Param("id")
	if id == "" {
		c.AbortWithStatus(http.StatusNotFound)
		return
	}

	if email, ok := s.Index.Get(id); ok {
		c.JSON(http.StatusOK, EmailResponse{Item: s.toEmailRecord(email, true)})
		return
	}

	c.AbortWithStatusJSON(http.StatusNotFound, ErrorResponse{Error: "email not found"})
}

// handleGetEmailRaw serves GET /emails/:id/raw: returns the raw .eml bytes.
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

func (s *Server) toEmailRecord(email *storage.Email, includeParsed bool) EmailRecord {
	if email == nil {
		return EmailRecord{}
	}

	var derived storage.DerivedInfo
	if s.Index != nil {
		derived = s.Index.DerivedInfoFor(email.Immutable.ID)
	}

	headers := make(map[string]string, len(email.Immutable.Headers))
	for k, v := range email.Immutable.Headers {
		if k == "subject" {
			headers[k] = decodeMIMEHeader(v)
			continue
		}
		headers[k] = v
	}

	immutable := email.Immutable
	immutable.Headers = headers

	record := EmailRecord{
		Immutable: immutable,
		State:     email.State,
		Derived:   derived,
	}

	if includeParsed {
		record.Parsed = email.Parsed
	}

	return record
}

func decodeMIMEHeader(value string) string {
	if value == "" {
		return value
	}
	var decoder mime.WordDecoder
	decoded, err := decoder.DecodeHeader(value)
	if err != nil {
		return value
	}
	return decoded
}
