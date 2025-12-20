package httpapi

import "github.com/peixotomdb/deadletter/internal/storage"

// EmailResponse wraps a single email payload for the API.
type EmailResponse struct {
	Item *storage.Email `json:"item"`
}

// EmailListResponse wraps the list endpoint payload.
type EmailListResponse struct {
	Items []*storage.Email `json:"items"`
}
