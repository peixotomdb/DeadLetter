package httpapi

import (
	"bytes"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

// TestOpenAPIServed checks that the embedded OpenAPI document is reachable,
// declares the YAML content type and starts with an OpenAPI 3.1 header.
func TestOpenAPIServed(t *testing.T) {
	s := NewServer(Options{})
	router := s.buildRouter()

	req := httptest.NewRequest(http.MethodGet, "/openapi.yaml", nil)
	rec := httptest.NewRecorder()
	router.ServeHTTP(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d, want %d", rec.Code, http.StatusOK)
	}
	if ct := rec.Header().Get("Content-Type"); !strings.HasPrefix(ct, "application/yaml") {
		t.Fatalf("content type = %q, want application/yaml", ct)
	}

	body := rec.Body.Bytes()
	if !bytes.HasPrefix(body, []byte("openapi: 3.1")) {
		t.Fatalf("body does not start with an openapi 3.1 header: %q", firstLine(body))
	}
	if !bytes.Equal(body, openapiSpec) {
		t.Fatal("served body differs from the embedded document")
	}
	for _, want := range []string{"\ninfo:\n", "\npaths:\n", "\ncomponents:\n", "  /openapi.yaml:\n"} {
		if !bytes.Contains(body, []byte(want)) {
			t.Errorf("body is missing %q", want)
		}
	}
}

func firstLine(b []byte) string {
	if i := bytes.IndexByte(b, '\n'); i >= 0 {
		return string(b[:i])
	}
	return string(b)
}
