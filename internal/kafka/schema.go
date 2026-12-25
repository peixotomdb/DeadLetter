package kafka

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"sort"
	"time"
)

// SchemaRegistryClient communicates with a Confluent-compatible Schema Registry.
type SchemaRegistryClient struct {
	BaseURL    string
	HTTPClient *http.Client
}

// NewSchemaRegistryClient creates a new Schema Registry client.
func NewSchemaRegistryClient(baseURL string) *SchemaRegistryClient {
	return &SchemaRegistryClient{
		BaseURL:    baseURL,
		HTTPClient: &http.Client{Timeout: 10 * time.Second},
	}
}

// SubjectInfo describes a schema subject.
type SubjectInfo struct {
	Subject    string         `json:"subject"`
	Versions   []int          `json:"versions"`
	LastSchema *SchemaVersion `json:"last_schema,omitempty"`
}

// SchemaVersion represents a specific version of a schema.
type SchemaVersion struct {
	Subject    string `json:"subject"`
	Version    int    `json:"version"`
	ID         int    `json:"id"`
	SchemaType string `json:"schemaType,omitempty"`
	Schema     string `json:"schema"`
}

// ListSubjects returns all registered subjects.
func (sr *SchemaRegistryClient) ListSubjects(ctx context.Context) ([]SubjectInfo, error) {
	if sr.BaseURL == "" {
		return nil, fmt.Errorf("schema registry URL not configured")
	}

	var subjects []string
	if err := sr.get(ctx, "/subjects", &subjects); err != nil {
		return nil, err
	}

	sort.Strings(subjects)
	result := make([]SubjectInfo, len(subjects))
	for i, s := range subjects {
		result[i] = SubjectInfo{Subject: s}
		var versions []int
		if err := sr.get(ctx, fmt.Sprintf("/subjects/%s/versions", s), &versions); err == nil {
			result[i].Versions = versions
		}
	}
	return result, nil
}

// GetSchema returns a specific schema version.
func (sr *SchemaRegistryClient) GetSchema(ctx context.Context, subject string, version string) (*SchemaVersion, error) {
	if sr.BaseURL == "" {
		return nil, fmt.Errorf("schema registry URL not configured")
	}

	var sv SchemaVersion
	path := fmt.Sprintf("/subjects/%s/versions/%s", subject, version)
	if err := sr.get(ctx, path, &sv); err != nil {
		return nil, err
	}
	return &sv, nil
}

// RegisterSchemaRequest describes a new schema to register.
type RegisterSchemaRequest struct {
	Schema     string `json:"schema"`
	SchemaType string `json:"schemaType,omitempty"` // AVRO, JSON, PROTOBUF
}

// RegisterSchema registers a new schema version under a subject.
func (sr *SchemaRegistryClient) RegisterSchema(ctx context.Context, subject string, req RegisterSchemaRequest) (*SchemaVersion, error) {
	if sr.BaseURL == "" {
		return nil, fmt.Errorf("schema registry URL not configured")
	}

	body, err := json.Marshal(req)
	if err != nil {
		return nil, err
	}

	url := fmt.Sprintf("%s/subjects/%s/versions", sr.BaseURL, subject)
	httpReq, err := http.NewRequestWithContext(ctx, http.MethodPost, url, bytes.NewReader(body))
	if err != nil {
		return nil, err
	}
	httpReq.Header.Set("Content-Type", "application/vnd.schemaregistry.v1+json")

	resp, err := sr.HTTPClient.Do(httpReq)
	if err != nil {
		return nil, fmt.Errorf("register schema: %w", err)
	}
	defer resp.Body.Close()

	if resp.StatusCode >= 400 {
		b, _ := io.ReadAll(resp.Body)
		return nil, fmt.Errorf("schema registry error (HTTP %d): %s", resp.StatusCode, string(b))
	}

	var result struct {
		ID int `json:"id"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&result); err != nil {
		return nil, err
	}

	return sr.GetSchema(ctx, subject, "latest")
}

// DeleteSubject deletes all versions of a subject.
func (sr *SchemaRegistryClient) DeleteSubject(ctx context.Context, subject string) error {
	if sr.BaseURL == "" {
		return fmt.Errorf("schema registry URL not configured")
	}

	url := fmt.Sprintf("%s/subjects/%s", sr.BaseURL, subject)
	req, err := http.NewRequestWithContext(ctx, http.MethodDelete, url, nil)
	if err != nil {
		return err
	}

	resp, err := sr.HTTPClient.Do(req)
	if err != nil {
		return fmt.Errorf("delete subject: %w", err)
	}
	defer resp.Body.Close()

	if resp.StatusCode >= 400 {
		b, _ := io.ReadAll(resp.Body)
		return fmt.Errorf("schema registry error (HTTP %d): %s", resp.StatusCode, string(b))
	}
	return nil
}

func (sr *SchemaRegistryClient) get(ctx context.Context, path string, out interface{}) error {
	url := sr.BaseURL + path
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, url, nil)
	if err != nil {
		return err
	}
	req.Header.Set("Accept", "application/vnd.schemaregistry.v1+json")

	resp, err := sr.HTTPClient.Do(req)
	if err != nil {
		return fmt.Errorf("schema registry request: %w", err)
	}
	defer resp.Body.Close()

	if resp.StatusCode >= 400 {
		b, _ := io.ReadAll(resp.Body)
		return fmt.Errorf("schema registry error (HTTP %d): %s", resp.StatusCode, string(b))
	}

	return json.NewDecoder(resp.Body).Decode(out)
}
