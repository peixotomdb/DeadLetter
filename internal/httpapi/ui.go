package httpapi

import (
	"net/http"
	"os"
	"path"
	"path/filepath"
	"strings"

	"github.com/gin-gonic/gin"
)

func (s *Server) attachUIRoutes(router *gin.Engine) {
	if s.UIRoot == "" {
		return
	}

	if s.Logger != nil {
		s.Logger.Printf("serving ui assets from %s", s.UIRoot)
	}

	router.NoRoute(func(c *gin.Context) {
		if c.Request.Method != http.MethodGet && c.Request.Method != http.MethodHead {
			c.AbortWithStatus(http.StatusNotFound)
			return
		}

		target := sanitizeUIPath(c.Request.URL.Path)
		if shouldServeIndex(s.UIRoot, target) {
			target = "/index.html"
		}

		full := filepath.Join(s.UIRoot, strings.TrimPrefix(target, "/"))
		if _, err := os.Stat(full); err != nil {
			c.AbortWithStatus(http.StatusNotFound)
			return
		}

		http.ServeFile(c.Writer, c.Request, full)
	})
}

func sanitizeUIPath(p string) string {
	if p == "" || p == "/" {
		return "/index.html"
	}
	if strings.HasSuffix(p, "/") {
		p += "index.html"
	}
	cleaned := path.Clean("/" + strings.TrimPrefix(p, "/"))
	if cleaned == "." || cleaned == "/" {
		return "/index.html"
	}
	return cleaned
}

func shouldServeIndex(root, target string) bool {
	if target == "/index.html" {
		return false
	}
	if ext := path.Ext(target); ext != "" {
		return false
	}

	full := filepath.Join(root, strings.TrimPrefix(target, "/"))
	info, err := os.Stat(full)
	if err == nil && !info.IsDir() {
		return false
	}
	return true
}
