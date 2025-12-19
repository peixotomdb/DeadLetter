package httpapi

import "github.com/peixotomdb/deadletter/internal/storage"

// EmailResponse wraps a single email metadata payload for the API.
type EmailResponse struct {
	Item *storage.Metadata `json:"item"`
}

// EmailListResponse wraps the list endpoint payload.
type EmailListResponse struct {
	Items []*storage.Metadata `json:"items"`
}
