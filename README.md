# Deadletter

Deadletter is a tiny SMTP sink for local development. Every message is captured once (raw `.eml` + immutable metadata) and indexed in memory so the HTTP API/UI can browse, replay and inspect the system without touching the filesystem directly. Derived insights (like repeated-message detection and a recent timeline) are computed in-memory so behaviour stays observable without extra persistence.

## Run

```bash
go run ./cmd/deadletter \
  -addr ":1025" \
  -http-addr ":8025" \
  -data-dir ./data \
  -http-allow-origins "http://localhost:3000" \
  -config-path ./deadletter-config.json \
  -ui-dir ./deadletter-ui/out
```

- `-data-dir` points to where `.eml/.json` files are created (gitignored by default)
- `-http-allow-origins` must include your UI origin while developing
- `-config-path` persists replay settings between restarts (JSON file, created automatically)
- `-ui-dir` (optional) serves a pre-built UI (for example, `pnpm --filter deadletter-ui build`)

## HTTP API

| Endpoint | Description |
| --- | --- |
| `GET /health` | Overall state: version, uptime, listener addresses, storage path, derived metrics + timeline + replay config |
| `GET /emails` | List email metadata ordered by `received_at` desc |
| `GET /emails/{id}` | Return metadata for a single email |
| `GET /emails/{id}/raw` | Return the raw `.eml` (`Content-Type: message/rfc822`) |
| `GET /config/replay` | Read the current replay configuration |
| `PUT /config/replay` | Update replay config (`enabled`, `host`, `port`, `helo`, `timeout_seconds`) |
| `GET /config/retention` | Read the current retention policy (`minutes`) |
| `PUT /config/retention` | Update how long emails are kept (minutes, up to 365 days) |
| `POST /replay` | Re-send a captured email using the stored replay config (`{ "id": "..." }`) |
| `POST /retention/cleanup` | Trigger retention cleanup immediately |
| `GET /events` | Server-Sent Events stream with lightweight backend notifications |

Replay is disabled by default. Enable it via `PUT /config/replay` (or by editing the config file), confirm the destination, and then trigger `POST /replay` for the target email. Each replay attempt logs to stdout and the HTTP response includes success/failure details, while the in-memory index updates the replay counters.

## CLI

A lightweight CLI (`deadletterctl`) is bundled for scripting around the HTTP API:

```bash
# list all emails
go run ./cmd/deadletterctl list

# inspect metadata
go run ./cmd/deadletterctl show <id>

# replay / export
go run ./cmd/deadletterctl replay <id>
go run ./cmd/deadletterctl export <id> eml
go run ./cmd/deadletterctl export <id> json
```

Override the API base by setting `DEADLETTER_API` or using `-api`.

## Send a sample email

```bash
./sendEmail --host 127.0.0.1 --port 1025 \
  --from eu@example.com --to tu@example.com
```

The helper uses Python's `smtplib`, prints the SMTP conversation for debugging, and all artifacts land under `data/YYYY-MM-DD/` (already gitignored).

## Docker image

Build and run the combined API + UI image locally:

```bash
docker build -t deadletter:local .
docker run --rm \
  -p 1025:1025 \
  -p 8025:8025 \
  -v "$PWD/data:/data" \
  deadletter:local
```

- SMTP listens on `localhost:1025`
- `http://localhost:8025` now serves both the API and the exported UI (all API endpoints keep their existing paths)

When developing the UI separately, run it with `NEXT_PUBLIC_API_BASE_URL=http://localhost:8025 pnpm dev` inside `deadletter-ui/` so the frontend keeps pointing at the Go API.
