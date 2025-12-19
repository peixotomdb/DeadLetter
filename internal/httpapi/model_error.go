package httpapi

// ErrorResponse standardizes error payloads for the API.
type ErrorResponse struct {
	Error string `json:"error"`
}
