package storage

import (
	"net/mail"
	"strings"
)

func buildImmutableHeaders(parsed ParsedEmail) map[string]string {
	headers := map[string]string{}
	for key, values := range parsed.Headers {
		if len(values) == 0 {
			continue
		}
		switch strings.ToLower(key) {
		case "subject", "date":
			headers[key] = values[0]
		}
	}
	if _, ok := headers["subject"]; !ok && len(parsed.Headers["subject"]) > 0 {
		headers["subject"] = parsed.Headers["subject"][0]
	}
	return headers
}

func extractEnvelope(headers map[string][]string, raw []byte) EnvelopeMetadata {
	env := EnvelopeMetadata{}
	if list, ok := headers["from"]; ok && len(list) > 0 {
		env.From = list[0]
	}
	if list, ok := headers["to"]; ok {
		env.To = append(env.To, list...)
	}
	if env.From != "" && len(env.To) > 0 {
		return env
	}

	msg, err := mail.ReadMessage(strings.NewReader(string(raw)))
	if err != nil {
		return env
	}
	if env.From == "" {
		env.From = strings.Join(msg.Header["From"], ", ")
	}
	if len(env.To) == 0 {
		env.To = append(env.To, msg.Header["To"]...)
	}
	return env
}
