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

	router.NoRoute(s.serveUI)
}

// serveUI writes the static export file matching the request path, or index.html.
func (s *Server) serveUI(c *gin.Context) {
	if s.UIRoot == "" {
		c.AbortWithStatus(http.StatusNotFound)
		return
	}
	if c.Request.Method != http.MethodGet && c.Request.Method != http.MethodHead {
		c.AbortWithStatus(http.StatusNotFound)
		return
	}

	target := sanitizeUIPath(c.Request.URL.Path)
	if serve, resolved := shouldServeIndex(s.UIRoot, target); serve {
		target = resolved
	}

	full := filepath.Join(s.UIRoot, strings.TrimPrefix(target, "/"))
	if _, err := os.Stat(full); err != nil {
		c.AbortWithStatus(http.StatusNotFound)
		return
	}

	http.ServeFile(c.Writer, c.Request, full)
}

// wantsHTML reports whether the client prefers an HTML response over JSON — i.e.,
// a browser navigation rather than an XHR/fetch call.
func wantsHTML(c *gin.Context) bool {
	accept := c.GetHeader("Accept")
	if accept == "" {
		return false
	}
	// Explicit JSON or wildcard-only requests (fetch defaults) stay on the API.
	if !strings.Contains(accept, "text/html") {
		return false
	}
	// If the request also accepts JSON explicitly with a quality marker, it's still HTML-preferring
	// when text/html is present — browsers send "text/html,application/xhtml+xml,...".
	return true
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

func shouldServeIndex(root, target string) (bool, string) {
	if target == "/index.html" {
		return false, ""
	}
	if ext := path.Ext(target); ext != "" {
		return false, ""
	}

	trimmed := strings.TrimPrefix(target, "/")

	// Check for Next.js static export route files: /kafka → kafka.html or kafka/index.html
	if trimmed != "" {
		// Try {route}.html first (e.g., kafka.html)
		routeHTML := filepath.Join(root, trimmed+".html")
		if _, err := os.Stat(routeHTML); err == nil {
			return true, "/" + trimmed + ".html"
		}
		// Try {route}/index.html (e.g., kafka/index.html)
		routeIndex := filepath.Join(root, trimmed, "index.html")
		if _, err := os.Stat(routeIndex); err == nil {
			return true, "/" + trimmed + "/index.html"
		}
	}

	full := filepath.Join(root, trimmed)
	info, err := os.Stat(full)
	if err == nil && !info.IsDir() {
		return false, ""
	}
	// Fallback to root index.html
	return true, "/index.html"
}
