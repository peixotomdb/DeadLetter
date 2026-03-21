package httpapi

import (
	"encoding/json"
	"net/http"
	"strconv"

	"github.com/gin-gonic/gin"
	redisclient "github.com/peixotomdb/deadletter/internal/redis"
)

// ---------- Config ----------

func (s *Server) handleGetRedisConfig(c *gin.Context) {
	if s.RedisClient == nil {
		c.JSON(http.StatusOK, gin.H{"config": redisclient.DefaultConfig(), "connected": false})
		return
	}
	cfg := s.RedisClient.Config()
	connected := s.RedisClient.Ping(c.Request.Context()) == nil
	c.JSON(http.StatusOK, gin.H{"config": cfg, "connected": connected})
}

func (s *Server) handleUpdateRedisConfig(c *gin.Context) {
	var cfg redisclient.Config
	if err := c.ShouldBindJSON(&cfg); err != nil {
		c.JSON(http.StatusBadRequest, ErrorResponse{Error: err.Error()})
		return
	}
	if cfg.Addr == "" {
		c.JSON(http.StatusBadRequest, ErrorResponse{Error: "addr is required"})
		return
	}

	if s.RedisClient != nil {
		s.RedisClient.Reconfigure(cfg)
	} else {
		s.RedisClient = redisclient.NewClient(cfg)
	}

	if s.ConfigStore != nil {
		s.ConfigStore.UpdateRedis(cfg)
	}

	connected := s.RedisClient.Ping(c.Request.Context()) == nil
	c.JSON(http.StatusOK, gin.H{"config": cfg, "connected": connected})
}

// ---------- Server Info ----------

func (s *Server) handleRedisInfo(c *gin.Context) {
	if s.RedisClient == nil {
		c.JSON(http.StatusServiceUnavailable, ErrorResponse{Error: "redis not configured"})
		return
	}
	info, err := s.RedisClient.Info(c.Request.Context())
	if err != nil {
		c.JSON(http.StatusBadGateway, ErrorResponse{Error: err.Error()})
		return
	}
	keys, _ := s.RedisClient.KeyCount(c.Request.Context())
	c.JSON(http.StatusOK, gin.H{"info": info, "keys": keys})
}

// ---------- Channels ----------

func (s *Server) handleListRedisChannels(c *gin.Context) {
	if s.RedisClient == nil {
		c.JSON(http.StatusServiceUnavailable, ErrorResponse{Error: "redis not configured"})
		return
	}
	pattern := c.DefaultQuery("pattern", "*")
	channels, err := s.RedisClient.ListChannels(c.Request.Context(), pattern)
	if err != nil {
		c.JSON(http.StatusBadGateway, ErrorResponse{Error: err.Error()})
		return
	}
	c.JSON(http.StatusOK, gin.H{"channels": channels})
}

// ---------- Publish ----------

func (s *Server) handleRedisPublish(c *gin.Context) {
	if s.RedisClient == nil {
		c.JSON(http.StatusServiceUnavailable, ErrorResponse{Error: "redis not configured"})
		return
	}
	var req struct {
		Channel string `json:"channel"`
		Message string `json:"message"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, ErrorResponse{Error: err.Error()})
		return
	}
	if req.Channel == "" {
		c.JSON(http.StatusBadRequest, ErrorResponse{Error: "channel is required"})
		return
	}

	receivers, err := s.RedisClient.Publish(c.Request.Context(), req.Channel, req.Message)
	if err != nil {
		c.JSON(http.StatusBadGateway, ErrorResponse{Error: err.Error()})
		return
	}
	c.JSON(http.StatusOK, gin.H{"published": true, "channel": req.Channel, "receivers": receivers})
}

// ---------- Subscribe (SSE) ----------

func (s *Server) handleRedisSubscribe(c *gin.Context) {
	if s.RedisClient == nil {
		c.JSON(http.StatusServiceUnavailable, ErrorResponse{Error: "redis not configured"})
		return
	}

	flusher, ok := c.Writer.(http.Flusher)
	if !ok {
		c.JSON(http.StatusInternalServerError, ErrorResponse{Error: "streaming not supported"})
		return
	}

	channel := c.Param("channel")
	if channel == "" {
		channel = c.Query("channel")
	}
	if channel == "" {
		c.JSON(http.StatusBadRequest, ErrorResponse{Error: "channel is required"})
		return
	}

	c.Writer.Header().Set("Content-Type", "text/event-stream")
	c.Writer.Header().Set("Cache-Control", "no-cache")
	c.Writer.Header().Set("Connection", "keep-alive")
	c.Writer.WriteHeader(http.StatusOK)
	flusher.Flush()

	ctx := c.Request.Context()
	msgCh, cancel := s.RedisClient.Subscribe(ctx, channel)
	defer cancel()

	for {
		select {
		case <-ctx.Done():
			return
		case msg, ok := <-msgCh:
			if !ok {
				return
			}
			data, err := json.Marshal(msg)
			if err != nil {
				continue
			}
			c.Writer.Write([]byte("data: "))
			c.Writer.Write(data)
			c.Writer.Write([]byte("\n\n"))
			flusher.Flush()
		}
	}
}

// ---------- Subscribe All (SSE with pattern) ----------

func (s *Server) handleRedisSubscribeAll(c *gin.Context) {
	if s.RedisClient == nil {
		c.JSON(http.StatusServiceUnavailable, ErrorResponse{Error: "redis not configured"})
		return
	}

	flusher, ok := c.Writer.(http.Flusher)
	if !ok {
		c.JSON(http.StatusInternalServerError, ErrorResponse{Error: "streaming not supported"})
		return
	}

	pattern := c.DefaultQuery("pattern", "*")

	c.Writer.Header().Set("Content-Type", "text/event-stream")
	c.Writer.Header().Set("Cache-Control", "no-cache")
	c.Writer.Header().Set("Connection", "keep-alive")
	c.Writer.WriteHeader(http.StatusOK)
	flusher.Flush()

	ctx := c.Request.Context()
	msgCh, cancel := s.RedisClient.PSubscribe(ctx, pattern)
	defer cancel()

	for {
		select {
		case <-ctx.Done():
			return
		case msg, ok := <-msgCh:
			if !ok {
				return
			}
			data, err := json.Marshal(msg)
			if err != nil {
				continue
			}
			c.Writer.Write([]byte("data: "))
			c.Writer.Write(data)
			c.Writer.Write([]byte("\n\n"))
			flusher.Flush()
		}
	}
}

// ---------- Keys ----------

func (s *Server) handleRedisKeys(c *gin.Context) {
	if s.RedisClient == nil {
		c.JSON(http.StatusServiceUnavailable, ErrorResponse{Error: "redis not configured"})
		return
	}
	pattern := c.DefaultQuery("pattern", "*")
	limit, _ := strconv.ParseInt(c.DefaultQuery("limit", "100"), 10, 64)

	keys, err := s.RedisClient.GetAllKeys(c.Request.Context(), pattern, limit)
	if err != nil {
		c.JSON(http.StatusBadGateway, ErrorResponse{Error: err.Error()})
		return
	}
	c.JSON(http.StatusOK, gin.H{"keys": keys, "count": len(keys)})
}

// ---------- Databases ----------

func (s *Server) handleRedisDatabases(c *gin.Context) {
	if s.RedisClient == nil {
		c.JSON(http.StatusServiceUnavailable, ErrorResponse{Error: "redis not configured"})
		return
	}
	dbs, err := s.RedisClient.ListDatabases(c.Request.Context())
	if err != nil {
		c.JSON(http.StatusBadGateway, ErrorResponse{Error: err.Error()})
		return
	}
	c.JSON(http.StatusOK, gin.H{"databases": dbs})
}
