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
		AllowMethods: []string{http.MethodGet, http.MethodPost, http.MethodPut, http.MethodOptions},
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
	router.GET("/events", s.handleEvents)

	emails := router.Group("/emails")
	{
		emails.GET("", s.handleListEmails)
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

	s.attachUIRoutes(router)

	return router
}
