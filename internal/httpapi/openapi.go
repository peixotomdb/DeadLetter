package httpapi

import (
	_ "embed"
	"net/http"

	"github.com/gin-gonic/gin"
)

// openapiSpec is the OpenAPI 3.1 description of this API. The file next to
// this source is the single source of truth; `make openapi-sync` copies it
// to docs/openapi.yaml for readers who do not run the binary.
//
//go:embed openapi.yaml
var openapiSpec []byte

// handleOpenAPI serves GET /openapi.yaml: returns the embedded OpenAPI document.
func (s *Server) handleOpenAPI(c *gin.Context) {
	c.Data(http.StatusOK, "application/yaml; charset=utf-8", openapiSpec)
}
