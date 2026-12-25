package httpapi

import (
	"bytes"
	"net/http"
	"strings"
	"sync"

	"github.com/gin-gonic/gin"

	"github.com/peixotomdb/deadletter/internal/update"
)

// updateCheckResponse is returned by GET /update/check.
type updateCheckResponse struct {
	Current         string `json:"current"`
	Latest          string `json:"latest"`
	UpdateAvailable bool   `json:"update_available"`
}

// updateApplyResponse is returned by POST /update/apply.
type updateApplyResponse struct {
	OK              bool   `json:"ok"`
	From            string `json:"from"`
	To              string `json:"to"`
	RestartRequired bool   `json:"restart_required"`
	Log             string `json:"log,omitempty"`
}

// one update at a time — prevents concurrent binary swaps.
var updateMu sync.Mutex

// handleUpdateCheck serves GET /update/check: compares the running version with the latest GitHub release.
func (s *Server) handleUpdateCheck(c *gin.Context) {
	// Reuse the updater in CheckOnly mode, but we want structured output,
	// not the stdout log — so we replicate the fetch manually.
	latest, err := update.FetchLatest("")
	if err != nil {
		c.JSON(http.StatusBadGateway, gin.H{"error": err.Error()})
		return
	}
	current := strings.TrimSpace(s.Version)
	c.JSON(http.StatusOK, updateCheckResponse{
		Current:         current,
		Latest:          latest,
		UpdateAvailable: !update.SameVersion(current, latest),
	})
}

// handleUpdateApply serves POST /update/apply: downloads, verifies and installs the latest release in place.
func (s *Server) handleUpdateApply(c *gin.Context) {
	if !updateMu.TryLock() {
		c.JSON(http.StatusConflict, gin.H{"error": "an update is already in progress"})
		return
	}
	defer updateMu.Unlock()

	current := strings.TrimSpace(s.Version)
	latest, err := update.FetchLatest("")
	if err != nil {
		c.JSON(http.StatusBadGateway, gin.H{"error": err.Error()})
		return
	}
	if update.SameVersion(current, latest) {
		c.JSON(http.StatusOK, updateApplyResponse{
			OK:              true,
			From:            current,
			To:              latest,
			RestartRequired: false,
			Log:             "already on latest",
		})
		return
	}

	var buf bytes.Buffer
	if err := update.Run(update.Options{
		CurrentVersion: current,
		Out:            &buf,
	}); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{
			"error": err.Error(),
			"log":   buf.String(),
		})
		return
	}

	c.JSON(http.StatusOK, updateApplyResponse{
		OK:              true,
		From:            current,
		To:              latest,
		RestartRequired: true,
		Log:             buf.String(),
	})
}
