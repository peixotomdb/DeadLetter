package webhook

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/base64"
	"fmt"
	"strconv"
	"strings"
	"testing"
	"time"
)

// sign builds a Standard Webhooks v1 signature for the given key bytes.
func sign(key []byte, id, ts, body string) string {
	mac := hmac.New(sha256.New, key)
	mac.Write([]byte(fmt.Sprintf("%s.%s.%s", id, ts, body)))
	return "v1," + base64.StdEncoding.EncodeToString(mac.Sum(nil))
}

func TestVerifyStandardWebhook(t *testing.T) {
	const body = `{"event":"order.created"}`
	const id = "msg_123"
	now := strconv.FormatInt(time.Now().Unix(), 10)
	stale := strconv.FormatInt(time.Now().Add(-10*time.Minute).Unix(), 10)
	future := strconv.FormatInt(time.Now().Add(10*time.Minute).Unix(), 10)

	// A secret that is not valid Base64 is used as raw bytes.
	plainSecret := "not base64! plain secret"
	// A valid Base64 secret is decoded first.
	rawKey := []byte("sixteen byte key")
	b64Secret := base64.StdEncoding.EncodeToString(rawKey)

	cases := []struct {
		name      string
		secret    string
		headers   map[string]string
		body      string
		wantNil   bool
		wantValid bool
		wantErr   string
	}{
		{
			name:      "valid plain secret",
			secret:    plainSecret,
			headers:   map[string]string{"Webhook-Id": id, "Webhook-Timestamp": now, "Webhook-Signature": sign([]byte(plainSecret), id, now, body)},
			body:      body,
			wantValid: true,
		},
		{
			name:      "valid base64 secret",
			secret:    b64Secret,
			headers:   map[string]string{"Webhook-Id": id, "Webhook-Timestamp": now, "Webhook-Signature": sign(rawKey, id, now, body)},
			body:      body,
			wantValid: true,
		},
		{
			name:    "base64 secret signed with its text form is rejected",
			secret:  b64Secret,
			headers: map[string]string{"Webhook-Id": id, "Webhook-Timestamp": now, "Webhook-Signature": sign([]byte(b64Secret), id, now, body)},
			body:    body,
			wantErr: "signature mismatch",
		},
		{
			name:      "lowercase header names",
			secret:    plainSecret,
			headers:   map[string]string{"webhook-id": id, "webhook-timestamp": now, "webhook-signature": sign([]byte(plainSecret), id, now, body)},
			body:      body,
			wantValid: true,
		},
		{
			name:      "one of several signatures matches",
			secret:    plainSecret,
			headers:   map[string]string{"Webhook-Id": id, "Webhook-Timestamp": now, "Webhook-Signature": "v1,AAAA " + sign([]byte(plainSecret), id, now, body) + " v1,BBBB"},
			body:      body,
			wantValid: true,
		},
		{
			name:    "bad signature",
			secret:  plainSecret,
			headers: map[string]string{"Webhook-Id": id, "Webhook-Timestamp": now, "Webhook-Signature": "v1,bm9wZQ=="},
			body:    body,
			wantErr: "signature mismatch",
		},
		{
			name:    "tampered body",
			secret:  plainSecret,
			headers: map[string]string{"Webhook-Id": id, "Webhook-Timestamp": now, "Webhook-Signature": sign([]byte(plainSecret), id, now, body)},
			body:    body + " ",
			wantErr: "signature mismatch",
		},
		{
			name:    "expired timestamp",
			secret:  plainSecret,
			headers: map[string]string{"Webhook-Id": id, "Webhook-Timestamp": stale, "Webhook-Signature": sign([]byte(plainSecret), id, stale, body)},
			body:    body,
			wantErr: "timestamp too old",
		},
		{
			name:    "timestamp in the future",
			secret:  plainSecret,
			headers: map[string]string{"Webhook-Id": id, "Webhook-Timestamp": future, "Webhook-Signature": sign([]byte(plainSecret), id, future, body)},
			body:    body,
			wantErr: "timestamp too old",
		},
		{
			name:    "non numeric timestamp",
			secret:  plainSecret,
			headers: map[string]string{"Webhook-Id": id, "Webhook-Timestamp": "yesterday", "Webhook-Signature": "v1,x"},
			body:    body,
			wantErr: "invalid Webhook-Timestamp",
		},
		{
			name:    "no standard webhook headers at all",
			secret:  plainSecret,
			headers: map[string]string{"Content-Type": "application/json"},
			body:    body,
			wantNil: true,
		},
		{
			name:    "missing id",
			secret:  plainSecret,
			headers: map[string]string{"Webhook-Timestamp": now, "Webhook-Signature": "v1,x"},
			body:    body,
			wantErr: "missing Webhook-Id",
		},
		{
			name:    "missing timestamp",
			secret:  plainSecret,
			headers: map[string]string{"Webhook-Id": id, "Webhook-Signature": "v1,x"},
			body:    body,
			wantErr: "missing Webhook-Timestamp",
		},
		{
			name:    "missing signature",
			secret:  plainSecret,
			headers: map[string]string{"Webhook-Id": id, "Webhook-Timestamp": now},
			body:    body,
			wantErr: "missing Webhook-Signature",
		},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			result := VerifyStandardWebhook(tc.secret, tc.headers, tc.body)
			if tc.wantNil {
				if result != nil {
					t.Fatalf("expected nil result, got %+v", result)
				}
				return
			}
			if result == nil {
				t.Fatalf("expected a result")
			}
			if result.Valid != tc.wantValid {
				t.Errorf("Valid = %v, want %v (error %q)", result.Valid, tc.wantValid, result.Error)
			}
			if tc.wantErr != "" && !strings.Contains(result.Error, tc.wantErr) {
				t.Errorf("Error = %q, want it to contain %q", result.Error, tc.wantErr)
			}
			if tc.wantValid && result.Error != "" {
				t.Errorf("valid result carries error %q", result.Error)
			}
			if headerValue(tc.headers, "Webhook-Id") != "" && result.WebhookID != id {
				t.Errorf("WebhookID = %q", result.WebhookID)
			}
		})
	}
}

func TestHeaderValueIsCaseInsensitive(t *testing.T) {
	headers := map[string]string{"X-Custom": "a", "content-type": "b"}
	if got := headerValue(headers, "x-custom"); got != "a" {
		t.Errorf("x-custom = %q", got)
	}
	if got := headerValue(headers, "Content-Type"); got != "b" {
		t.Errorf("Content-Type = %q", got)
	}
	if got := headerValue(headers, "Missing"); got != "" {
		t.Errorf("Missing = %q", got)
	}
}
