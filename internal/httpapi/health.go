package httpapi

import (
	"net/http"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/peixotomdb/deadletter/internal/config"
	"github.com/peixotomdb/deadletter/internal/storage"
)

type healthResponse struct {
	Version       string           `json:"version"`
	UptimeSeconds int64            `json:"uptime_seconds"`
	Metrics       storage.Metrics  `json:"metrics"`
	SMTP          componentStatus  `json:"smtp"`
	HTTP          componentStatus  `json:"http"`
	Storage       storageStatus    `json:"storage"`
	Replay        replayHealthInfo `json:"replay"`
}

type componentStatus struct {
	Addr   string `json:"addr"`
	Status string `json:"status"`
}

type storageStatus struct {
	DataDir string `json:"data_dir"`
}

type replayHealthInfo struct {
	Config config.ReplayConfig `json:"config"`
}

func (s *Server) handleHealth(c *gin.Context) {
	metrics := storage.Metrics{}
	if s.Index != nil {
		metrics = s.Index.MetricsSnapshot()
	}
	uptime := int64(time.Since(s.StartedAt).Seconds())
	resp := healthResponse{
		Version:       s.Version,
		UptimeSeconds: uptime,
		Metrics:       metrics,
		SMTP: componentStatus{
			Addr:   s.SMTPAddr,
			Status: "listening",
		},
		HTTP: componentStatus{
			Addr:   s.Addr,
			Status: "listening",
		},
		Storage: storageStatus{
			DataDir: s.DataDir,
		},
	}

	if s.ConfigStore != nil {
		resp.Replay.Config = s.ConfigStore.Replay()
	} else {
		resp.Replay.Config = config.DefaultReplayConfig()
	}

	c.JSON(http.StatusOK, resp)
}
