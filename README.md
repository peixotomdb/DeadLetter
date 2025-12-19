# Deadletter

A tiny SMTP sink for local development. Every message is stored exactly as sent (`.eml`), a sibling `.json` captures metadata, and a minimal HTTP API lets you inspect what landed.

## Run

```bash
go run ./cmd/deadletter \
  -addr ":1025" \
  -http-addr ":8025" \
  -data-dir ./data \
  -http-allow-origins "http://localhost:3000"
```

Startup logs show both ports and the data directory.

## HTTP API

- `GET /emails` → list metadata ordered by `received_at` desc  
- `GET /emails/{id}` → return the JSON metadata  
- `GET /emails/{id}/raw` → return the raw `.eml` (`Content-Type: message/rfc822`)
