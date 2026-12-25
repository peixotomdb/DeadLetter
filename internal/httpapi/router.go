package httpapi

import (
	"io"
	"net/http"

	"github.com/gin-contrib/cors"
	"github.com/gin-gonic/gin"
)

func (s *Server) buildRouter() *gin.Engine {
	gin.SetMode(gin.ReleaseMode)
	router := gin.New()
	corsConfig := cors.Config{
		AllowMethods: []string{http.MethodGet, http.MethodPost, http.MethodPut, http.MethodDelete, http.MethodOptions},
		AllowHeaders: []string{"*"},
	}
	if len(s.Origins) == 0 {
		corsConfig.AllowAllOrigins = true
	} else {
		corsConfig.AllowOrigins = s.Origins
	}

	router.Use(
		gin.LoggerWithWriter(io.Discard),
		gin.Recovery(),
		cors.New(corsConfig),
	)

	router.GET("/health", s.handleHealth)
	router.GET("/openapi.yaml", s.handleOpenAPI)
	router.GET("/events", s.handleEvents)

	emails := router.Group("/emails")
	{
		emails.GET("", s.handleListEmails)
		emails.POST("/send-test", s.handleSendTestEmail)
		emails.GET("/:id", s.handleGetEmail)
		emails.GET("/:id/raw", s.handleGetEmailRaw)
	}

	config := router.Group("/config")
	{
		config.GET("/replay", s.handleGetReplayConfig)
		config.PUT("/replay", s.handleUpdateReplayConfig)
		config.GET("/retention", s.handleGetRetentionConfig)
		config.PUT("/retention", s.handleUpdateRetentionConfig)
	}

	router.POST("/replay", s.handleReplay)
	router.POST("/retention/cleanup", s.handleRunCleanup)
	router.POST("/retention/cleanup/all", s.handleRunCleanupAll)

	updateGroup := router.Group("/update")
	{
		updateGroup.GET("/check", s.handleUpdateCheck)
		updateGroup.POST("/apply", s.handleUpdateApply)
	}

	// Kafka routes
	kafkaGroup := router.Group("/kafka")
	{
		kafkaGroup.GET("/config", s.handleGetKafkaConfig)
		kafkaGroup.PUT("/config", s.handleUpdateKafkaConfig)
		kafkaGroup.GET("/brokers", s.handleListBrokers)

		kafkaGroup.GET("/topics", s.handleListTopics)
		kafkaGroup.POST("/topics", s.handleCreateTopic)
		kafkaGroup.GET("/topics/:name", s.handleGetTopic)
		kafkaGroup.DELETE("/topics/:name", s.handleDeleteTopic)
		kafkaGroup.GET("/topics/:name/messages", s.handleBrowseMessages)
		kafkaGroup.GET("/topics/:name/tail", s.handleTailMessages)
		kafkaGroup.POST("/topics/:name/messages", s.handleProduceMessage)

		kafkaGroup.GET("/consumers", s.handleListConsumerGroups)
		kafkaGroup.GET("/consumers/:groupId", s.handleGetConsumerGroup)
		kafkaGroup.POST("/consumers/:groupId/reset", s.handleResetOffsets)

		kafkaGroup.GET("/schemas", s.handleListSchemas)
		kafkaGroup.GET("/schemas/:subject", s.handleGetSchema)
		kafkaGroup.POST("/schemas/:subject", s.handleRegisterSchema)
		kafkaGroup.DELETE("/schemas/:subject", s.handleDeleteSchema)

		kafkaGroup.POST("/deserialize", s.handleDeserializeMessage)
	}

	// Redis routes
	redisGroup := router.Group("/redis")
	{
		redisGroup.GET("/config", s.handleGetRedisConfig)
		redisGroup.PUT("/config", s.handleUpdateRedisConfig)
		redisGroup.GET("/info", s.handleRedisInfo)
		redisGroup.GET("/channels", s.handleListRedisChannels)
		redisGroup.POST("/publish", s.handleRedisPublish)
		redisGroup.GET("/subscribe/:channel", s.handleRedisSubscribe)
		redisGroup.GET("/subscribe", s.handleRedisSubscribeAll)
		redisGroup.GET("/keys", s.handleRedisKeys)
		redisGroup.GET("/databases", s.handleRedisDatabases)
	}

	// Webhook API routes
	webhookAPI := router.Group("/webhook")
	{
		webhookAPI.GET("/requests", s.handleListWebhooks)
		webhookAPI.GET("/requests/:id", s.handleGetWebhook)
		webhookAPI.POST("/replay", s.handleReplayWebhook)
		webhookAPI.GET("/config", s.handleGetWebhookConfig)
		webhookAPI.PUT("/config", s.handleUpdateWebhookConfig)
		webhookAPI.POST("/cleanup", s.handleCleanupWebhooks)
		webhookAPI.GET("/events", s.handleWebhookEvents)
	}

	// Webhook catch-all: captures any request to /webhooks/**
	webhookCatchAll := func(c *gin.Context) { s.handleWebhookCatchAll(c) }
	router.GET("/webhooks/*path", webhookCatchAll)
	router.POST("/webhooks/*path", webhookCatchAll)
	router.PUT("/webhooks/*path", webhookCatchAll)
	router.PATCH("/webhooks/*path", webhookCatchAll)
	router.DELETE("/webhooks/*path", webhookCatchAll)

	s.attachUIRoutes(router)

	return router
}
