package webhook

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/base64"
	"fmt"
	"strconv"
	"strings"
	"time"
)

// maxTimestampDrift is how far a webhook timestamp may deviate from now.
const maxTimestampDrift = 5 * time.Minute

// VerifyStandardWebhook verifies a Standard Webhooks signature.
//
// The secret may be raw Base64 or plain text; the function tries Base64
// decoding first and falls back to using the secret bytes directly.
//
// Signature format:  v1,<base64-encoded HMAC-SHA256>
// Signed content:    {webhook-id}.{webhook-timestamp}.{body}
func VerifyStandardWebhook(secret string, headers map[string]string, body string) *VerificationResult {
	webhookID := headerValue(headers, "Webhook-Id")
	webhookTS := headerValue(headers, "Webhook-Timestamp")
	webhookSig := headerValue(headers, "Webhook-Signature")

	// Missing headers → not a Standard Webhook, skip verification silently
	if webhookID == "" && webhookTS == "" && webhookSig == "" {
		return nil
	}

	result := &VerificationResult{WebhookID: webhookID}

	if webhookID == "" {
		result.Error = "missing Webhook-Id header"
		return result
	}
	if webhookTS == "" {
		result.Error = "missing Webhook-Timestamp header"
		return result
	}
	if webhookSig == "" {
		result.Error = "missing Webhook-Signature header"
		return result
	}

	// Parse timestamp
	ts, err := strconv.ParseInt(webhookTS, 10, 64)
	if err != nil {
		result.Error = fmt.Sprintf("invalid Webhook-Timestamp: %v", err)
		return result
	}
	result.Timestamp = ts

	// Check timestamp drift
	webhookTime := time.Unix(ts, 0)
	drift := time.Since(webhookTime)
	if drift < 0 {
		drift = -drift
	}
	if drift > maxTimestampDrift {
		result.Error = fmt.Sprintf("timestamp too old or too far in the future (drift: %s)", drift.Round(time.Second))
		return result
	}

	// Derive key bytes: try Base64 decode first, fall back to raw
	keyBytes, err := base64.StdEncoding.DecodeString(secret)
	if err != nil {
		// Not valid Base64, use raw bytes
		keyBytes = []byte(secret)
	}

	// Compute expected signature
	signedContent := fmt.Sprintf("%s.%s.%s", webhookID, webhookTS, body)
	mac := hmac.New(sha256.New, keyBytes)
	mac.Write([]byte(signedContent))
	expectedSig := "v1," + base64.StdEncoding.EncodeToString(mac.Sum(nil))

	// The Webhook-Signature header may contain multiple signatures separated by spaces
	signatures := strings.Fields(webhookSig)
	for _, sig := range signatures {
		if hmac.Equal([]byte(sig), []byte(expectedSig)) {
			result.Valid = true
			return result
		}
	}

	result.Error = "signature mismatch"
	return result
}

// headerValue does a case-insensitive header lookup.
func headerValue(headers map[string]string, key string) string {
	if v, ok := headers[key]; ok {
		return v
	}
	lower := strings.ToLower(key)
	for k, v := range headers {
		if strings.ToLower(k) == lower {
			return v
		}
	}
	return ""
}
