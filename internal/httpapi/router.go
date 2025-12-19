package httpapi

import (
	"github.com/gin-gonic/gin"
)

func (s *Server) buildRouter() *gin.Engine {
	gin.SetMode(gin.ReleaseMode)
	router := gin.New()
	router.Use(gin.LoggerWithWriter(s.Logger.Writer()), gin.Recovery())

	emails := router.Group("/emails")
	{
		emails.GET("", s.handleListEmails)
		emails.GET("/:id", s.handleGetEmail)
		emails.GET("/:id/raw", s.handleGetEmailRaw)
	}

	return router
}
