package httpapi

import (
	"io"
	"io/fs"
	"mime"
	"net/http"
	"os"
	"path"
	"path/filepath"
	"strings"

	"github.com/gin-gonic/gin"
)

func (s *Server) attachUIRoutes(router *gin.Engine) {
	if s.UIRoot == "" && s.UIFS == nil {
		return
	}
	if s.Logger != nil {
		if s.UIRoot != "" {
			s.Logger.Printf("serving ui assets from %s", s.UIRoot)
		} else {
			s.Logger.Printf("serving ui assets from embedded bundle")
		}
	}
	router.NoRoute(s.serveUI)
}

// serveUI writes the static export file matching the request path, or index.html.
func (s *Server) serveUI(c *gin.Context) {
	if s.UIRoot == "" && s.UIFS == nil {
		c.AbortWithStatus(http.StatusNotFound)
		return
	}
	if c.Request.Method != http.MethodGet && c.Request.Method != http.MethodHead {
		c.AbortWithStatus(http.StatusNotFound)
		return
	}

	target := sanitizeUIPath(c.Request.URL.Path)
	if serve, resolved := s.shouldServeIndex(target); serve {
		target = resolved
	}

	key := strings.TrimPrefix(target, "/")
	if s.serveUIFile(c, key) {
		return
	}
	c.AbortWithStatus(http.StatusNotFound)
}

// serveUIFile writes the named asset from whichever UI source is configured.
// Returns true if the response was written, false if the asset wasn't found.
func (s *Server) serveUIFile(c *gin.Context, key string) bool {
	if s.UIRoot != "" {
		full := filepath.Join(s.UIRoot, key)
		if _, err := os.Stat(full); err == nil {
			// NoRoute pre-sets status 404, so reset before ServeFile writes.
			c.Status(http.StatusOK)
			http.ServeFile(c.Writer, c.Request, full)
			return true
		}
		return false
	}
	return s.serveFromFS(c, key)
}

func (s *Server) serveFromFS(c *gin.Context, key string) bool {
	if s.UIFS == nil {
		return false
	}
	f, err := s.UIFS.Open(key)
	if err != nil {
		return false
	}
	defer f.Close()
	stat, err := f.Stat()
	if err != nil || stat.IsDir() {
		return false
	}
	if ct := mime.TypeByExtension(filepath.Ext(key)); ct != "" {
		c.Writer.Header().Set("Content-Type", ct)
	}
	c.Status(http.StatusOK)
	if _, err := io.Copy(c.Writer, f); err != nil {
		return false
	}
	return true
}

// wantsHTML reports whether the client prefers an HTML response over JSON — i.e.,
// a browser navigation rather than an XHR/fetch call.
func wantsHTML(c *gin.Context) bool {
	accept := c.GetHeader("Accept")
	if accept == "" {
		return false
	}
	if !strings.Contains(accept, "text/html") {
		return false
	}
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

func (s *Server) shouldServeIndex(target string) (bool, string) {
	if target == "/index.html" {
		return false, ""
	}
	if ext := path.Ext(target); ext != "" {
		return false, ""
	}

	trimmed := strings.TrimPrefix(target, "/")

	// Next.js static export: /kafka → kafka.html or kafka/index.html
	if trimmed != "" {
		if s.uiExists(trimmed + ".html") {
			return true, "/" + trimmed + ".html"
		}
		if s.uiExists(trimmed + "/index.html") {
			return true, "/" + trimmed + "/index.html"
		}
	}

	if info, ok := s.uiStat(trimmed); ok && !info.IsDir() {
		return false, ""
	}
	return true, "/index.html"
}

func (s *Server) uiExists(key string) bool {
	_, ok := s.uiStat(key)
	return ok
}

func (s *Server) uiStat(key string) (fs.FileInfo, bool) {
	if s.UIRoot != "" {
		info, err := os.Stat(filepath.Join(s.UIRoot, key))
		if err != nil {
			return nil, false
		}
		return info, true
	}
	if s.UIFS == nil {
		return nil, false
	}
	info, err := fs.Stat(s.UIFS, key)
	if err != nil {
		return nil, false
	}
	return info, true
}
