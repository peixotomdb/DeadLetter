<p align="center">
  <img src="deadletter-ui/public/WhiteBackgroundLogo.jpg" alt="Deadletter logo" width="420"/>
</p>

<h3 align="center">WHERE EMAILS GO TO REST</h3>

<p align="center">
  A tiny SMTP sink for local development.<br/>
  Built for debugging, observability, and peace of mind.
</p>

---

## 📮 What is Deadletter?

Deadletter is a small, self-contained SMTP sink designed for local development and testing.

Instead of sending emails to real SMTP providers, applications send them to Deadletter. Every message is captured exactly once (as a raw `.eml` file plus immutable metadata) and indexed in memory so it can be inspected, replayed, and observed through a simple HTTP API or web UI.

The filesystem is the source of truth. In-memory state exists only to support fast inspection, derived metrics, timelines, and replay counters.

Deadletter is intentionally minimal: no external dependencies, no fake inboxes, and no risk of accidentally delivering emails to real users.

---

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

- `-data-dir` defines where `.eml` and `.json` files are written (gitignored by default)
- `-http-allow-origins` must include your UI origin while developing
- `-config-path` persists replay configuration between restarts (created automatically)
- `-ui-dir` (optional) serves a pre-built UI (for example, `pnpm --filter deadletter-ui build`)

After startup:
- SMTP listens on `localhost:1025`
- HTTP API (and UI, if enabled) is available at `http://localhost:8025`

---

## HTTP API

| Endpoint | Description |
| --- | --- |
| `GET /health` | Overall state: version, uptime, listener addresses, storage path, derived metrics, timeline, replay config |
| `GET /emails` | List email metadata ordered by `received_at` descending |
| `GET /emails/{id}` | Metadata for a single email |
| `GET /emails/{id}/raw` | Raw `.eml` (`Content-Type: message/rfc822`) |
| `GET /config/replay` | Read replay configuration |
| `PUT /config/replay` | Update replay config (`enabled`, `host`, `port`, `helo`, `timeout_seconds`) |
| `GET /config/retention` | Read retention policy (`minutes`) |
| `PUT /config/retention` | Update retention duration (minutes, up to 365 days) |
| `POST /replay` | Re-send a captured email using stored replay config (`{ "id": "..." }`) |
| `POST /retention/cleanup` | Trigger retention cleanup immediately |
| `GET /events` | Server-Sent Events stream with backend notifications |

Replay is disabled by default. Enable it via `PUT /config/replay` (or by editing the config file), confirm the destination, and then trigger `POST /replay` for a specific email.

Each replay attempt is logged to stdout and reflected in the in-memory index.

---

## CLI

A lightweight CLI (`deadletterctl`) is bundled for scripting against the HTTP API.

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

The API base URL can be overridden using the `DEADLETTER_API` environment variable or the `-api` flag.

---

## Send a Sample Email

```bash
./sendEmail --host 127.0.0.1 --port 1025 \
  --from eu@example.com --to tu@example.com
```

The helper uses Python’s `smtplib`, prints the SMTP conversation for debugging, and writes all artifacts under `data/YYYY-MM-DD/` (already gitignored).

---

## Docker Image

Build and run the combined API + UI image locally.

```bash
docker build -t deadletter:local .
docker run --rm \
  -p 1025:1025 \
  -p 8025:8025 \
  -v "$PWD/data:/data" \
  deadletter:local
```

- SMTP listens on `localhost:1025`
- `http://localhost:8025` serves both the API and the exported UI
- All API paths remain unchanged

---

## UI Development

When developing the UI separately, point it at the local API:

```bash
NEXT_PUBLIC_API_BASE_URL=http://localhost:8025 npm run dev
```

This allows the frontend to interact directly with the Go backend during development.

---

## Data and Retention

Captured emails are written to disk and indexed in memory.

Retention is configurable in minutes and controls how long messages are kept. Cleanup can be triggered manually or runs automatically based on the configured policy.

---

<p align="center">
  Made with &lt;3 by Luis Peixoto
</p>
