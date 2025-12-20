package httpapi

import "github.com/peixotomdb/deadletter/internal/storage"

// EmailRecord is the payload sent to clients.
type EmailRecord struct {
	Immutable storage.ImmutableMetadata `json:"immutable"`
	State     storage.EmailState        `json:"state"`
	Derived   storage.DerivedInfo       `json:"derived"`
	Parsed    storage.ParsedEmail       `json:"parsed,omitempty"`
}

// EmailResponse wraps a single email payload for the API.
type EmailResponse struct {
	Item EmailRecord `json:"item"`
}

// EmailListResponse wraps the list endpoint payload.
type EmailListResponse struct {
	Items []EmailRecord `json:"items"`
}
