<p align="center">
  <img src="deadletter-ui/public/WhiteBackgroundLogo.jpg" alt="deadLetter logo" width="360"/>
</p>

<h1 align="center">📮 deadLetter</h1>
<h3 align="center"><em>Where messages go to rest.</em></h3>

<p align="center">
  <strong>One binary.</strong> Capture SMTP. Browse Kafka. Watch Redis. Catch webhooks.<br/>
  Local-first. Zero accidental deliveries. No SaaS, no signup, no telemetry.
</p>

<p align="center">
  <a href="https://github.com/deadletter-engine/homebrew-deadletter/releases"><img alt="Release" src="https://img.shields.io/github/v/release/deadletter-engine/homebrew-deadletter?color=blueviolet&label=release"></a>
  <a href="https://hub.docker.com/r/peixotomdb/deadletter"><img alt="Docker" src="https://img.shields.io/docker/pulls/peixotomdb/deadletter?color=2496ED&logo=docker&logoColor=white"></a>
  <a href="https://github.com/peixotomdb/deadletter/actions/workflows/go.yml"><img alt="CI" src="https://github.com/peixotomdb/deadletter/actions/workflows/go.yml/badge.svg"></a>
  <img alt="Go" src="https://img.shields.io/badge/go-1.26%2B-00ADD8?logo=go&logoColor=white">
  <a href="./LICENSE"><img alt="License" src="https://img.shields.io/badge/license-MIT-green"></a>
  <a href="https://deadletter.peixotomdb.com"><img alt="Website" src="https://img.shields.io/badge/website-deadletter.peixotomdb.com-0b0b0b"></a>
</p>

<p align="center">
  <a href="#homebrew-recommended-on-macoslinux"><img alt="macOS" src="https://img.shields.io/badge/macOS-arm64%20%7C%20amd64-000000?logo=apple&logoColor=white"></a>
  <a href="#debian--rpm"><img alt="Linux" src="https://img.shields.io/badge/Linux-arm64%20%7C%20amd64-FCC624?logo=linux&logoColor=black"></a>
  <a href="#windows"><img alt="Windows" src="https://img.shields.io/badge/Windows-arm64%20%7C%20amd64-0078D4"></a>
  <a href="#docker"><img alt="Docker" src="https://img.shields.io/badge/Docker-multi--arch-2496ED?logo=docker&logoColor=white"></a>
  <a href="#homebrew-recommended-on-macoslinux"><img alt="Homebrew" src="https://img.shields.io/badge/Homebrew-tap-FBB040?logo=homebrew&logoColor=black"></a>
</p>

<p align="center">
  <img src="docs/demo.gif" alt="deadLetter demo: inbox with a rendered email, webhook inbox, Kafka overview and Redis overview" width="900"/>
</p>

```console
$ brew tap deadletter-engine/deadletter && brew install deadletter
$ deadletter up --smtp :1025 --kafka :9092 --redis :6379

📮 deadLetter v3.9.0 · Where messages go to rest
[14:02:18] ● storage   ./data · 0 captured
[14:02:18] ● kafka     brokers :9092
[14:02:18] ● redis     :6379
[14:02:18] ● webhooks  listening on :8025/webhooks/* · 0 stored
[14:02:18] ● smtp      listening on :1025
[14:02:18] ● api       http://localhost:8025

→ open http://localhost:8025
```

## Table of contents

- [Why deadletter?](#why-deadletter)
- [Screenshots](#screenshots)
- [Feature comparison](#feature-comparison)
- [Install](#install)
- [First run & updates](#first-run--updates)
- [Quick start](#quick-start)
- [CLI](#cli)
- [macOS menu bar app](#macos-menu-bar-app)
- [Configuration](#configuration)
- [Architecture](#architecture)
- [Feature reference](#feature-reference)
- [HTTP API](#http-api)
- [Server-Sent Events](#server-sent-events)
- [Data model](#data-model)
- [Traffic generators](#traffic-generators)
- [Repository layout](#repository-layout)
- [Operational notes](#operational-notes)
- [What deadletter is not](#what-deadletter-is-not)
- [Contributing](#contributing)
- [License](#license)

## Why deadletter?

Dev loops stall when messages disappear. An email that a staging SMTP silently swallowed. A Kafka message you can't find three partitions later. A Redis channel you need to eavesdrop on for thirty seconds. A webhook the remote vendor fired once at 3am.

**deadletter is the single local stop for all of that.** Run it next to your app. Point your SMTP, Kafka, Redis and webhook clients at it. Open the UI. Every message captured, replayable, durable on disk, and never leaving your machine.

- 🏠 **Local-first.** No SaaS, no account, no outbound traffic unless you press a button. The filesystem is the source of truth.
- 📦 **Single binary.** Static Go binary with the UI embedded, or a distroless Docker image. No JVM, no Node runtime, no Ruby gem chain.
- 🔌 **Four protocols, one UI.** SMTP inbox, Kafka browser, Redis pub/sub and key browser, webhook catch-all. Shared config, storage and live updates.
- 🛡️ **Safe by default.** Replay and forward are opt-in. Captures stay on disk until you explicitly re-send them.
- 🎛️ **Ops-free.** Retention runs in-process. CORS is tunable. SSE keeps the UI live with no websockets to babysit.

## Screenshots

| Inbox | Webhooks |
|---|---|
| ![Email inbox with rendered HTML preview](docs/screenshots/emails.png) | ![Webhook inbox with pretty-printed JSON body](docs/screenshots/webhooks.png) |

| Kafka | Redis |
|---|---|
| ![Kafka overview with topics and live activity](docs/screenshots/kafka.png) | ![Redis overview with active channels and keys](docs/screenshots/redis.png) |

Dark and light themes, command palette (`⌘K`), optional sound on new message.

## Feature comparison

**deadletter is the only tool that covers all four message surfaces in a single binary.**

| Tool | SMTP | Kafka | Redis | Webhooks | Web UI | Local-first | Single binary | OSS | Pricing |
|---|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|---|
| **📮 deadletter** | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | Free |
| [Mailpit](https://github.com/axllent/mailpit) | ✅ | ❌ | ❌ | ❌ | ✅ | ✅ | ✅ | ✅ | Free |
| [MailHog](https://github.com/mailhog/MailHog) | ✅ | ❌ | ❌ | ❌ | ✅ | ✅ | ✅ | ✅ | Free (unmaintained) |
| [MailCatcher](https://mailcatcher.me) | ✅ | ❌ | ❌ | ❌ | ✅ | ✅ | ❌ (Ruby gem) | ✅ | Free |
| [Mailtrap](https://mailtrap.io) | ✅ | ❌ | ❌ | ❌ | ✅ | ❌ SaaS | ❌ | ❌ | Free tier + paid |
| [webhook.site](https://webhook.site) | ❌ | ❌ | ❌ | ✅ | ✅ | ❌ SaaS | ❌ | partial | Free + paid |
| [Smee.io](https://smee.io) | ❌ | ❌ | ❌ | ✅ | ✅ | ❌ SaaS | ❌ | ✅ | Free |
| [Hookdeck](https://hookdeck.com) | ❌ | ❌ | ❌ | ✅ | ✅ | ❌ SaaS | ❌ | ❌ | Free tier + paid |
| [ngrok](https://ngrok.com) (inspect) | ❌ | ❌ | ❌ | ✅ | ✅ | partial | ✅ | ❌ | Free + paid |
| [Kafka UI (Provectus)](https://github.com/provectus/kafka-ui) | ❌ | ✅ | ❌ | ❌ | ✅ | ✅ | ❌ (JAR/Docker) | ✅ | Free |
| [Redpanda Console](https://github.com/redpanda-data/console) | ❌ | ✅ | ❌ | ❌ | ✅ | ✅ | ✅ | partial | Free + Enterprise |
| [AKHQ](https://akhq.io) | ❌ | ✅ | ❌ | ❌ | ✅ | ✅ | ❌ (JAR/Docker) | ✅ | Free |
| [Conduktor](https://conduktor.io) | ❌ | ✅ | ❌ | ❌ | ✅ | partial | ❌ (Docker) | ❌ | Free tier + paid |
| [RedisInsight](https://redis.io/insight) | ❌ | ❌ | ✅ | ❌ | ✅ | ✅ (desktop) | ✅ | ❌ | Free |
| [Redis Commander](https://github.com/joeferner/redis-commander) | ❌ | ❌ | ✅ | ❌ | ✅ | ✅ | ❌ (Node) | ✅ | Free |

> Tools outside the message-inbox niche (Postman, Wireshark, general log aggregators) are not listed. The matrix focuses on direct substitutes for at least one of deadletter's surfaces.

## Install

Pre-built binaries for macOS, Linux and Windows (amd64 and arm64) are published on every release at
[deadletter-engine/homebrew-deadletter/releases](https://github.com/deadletter-engine/homebrew-deadletter/releases),
together with `.deb` and `.rpm` packages, a `checksums.txt` signed with cosign and an SBOM per archive.

### Homebrew (recommended on macOS/Linux)

```bash
brew tap deadletter-engine/deadletter
brew install deadletter
```

Upgrade with `brew upgrade deadletter`. Run as a background service with `brew services start deadletter`
(data lives in `$(brew --prefix)/var/deadletter`, logs in `$(brew --prefix)/var/log/deadletter.log`).

### curl | bash

```bash
curl -fsSL https://deadletter.dev/install.sh | bash
```

Downloads the latest release for your OS/arch, verifies its SHA256 against the published `checksums.txt`, and installs to `/usr/local/bin`.
Respects `NO_COLOR`, `DEADLETTER_VERSION=v3.9.0` and `DEADLETTER_PREFIX=/opt`.

Prefer to read before running? [install.sh](./install.sh) is ~140 lines of plain bash.

### Debian / RPM

Download the `.deb` or `.rpm` for your architecture from the
[releases page](https://github.com/deadletter-engine/homebrew-deadletter/releases) and install it:

```bash
sudo dpkg -i deadletter_*_linux_amd64.deb     # Debian, Ubuntu
sudo rpm -i deadletter_*_linux_amd64.rpm      # Fedora, RHEL, openSUSE
```

The packages put `deadletter` and `deadletterctl` in `/usr/bin`. No systemd unit is shipped; run `deadletter up` by hand or under your own supervisor.

### Windows

Download `deadletter_<version>_windows_amd64.zip` (or `windows_arm64`) from the
[releases page](https://github.com/deadletter-engine/homebrew-deadletter/releases), unzip it and run `deadletter.exe up` from a terminal.
Or skip the download and use Docker, below. The `curl | bash` installer and `deadletter update` do not run on Windows.

### Docker

```bash
docker run --rm -p 1025:1025 -p 8025:8025 \
  -v "$PWD/data:/data" \
  peixotomdb/deadletter:latest
```

Full local stack (deadletter + Kafka + Schema Registry + Redis) via docker compose:

```bash
docker compose up
```

Images are multi-arch (`linux/amd64`, `linux/arm64`) and distroless. See [DOCKERHUB.md](./DOCKERHUB.md) for the image notes.
The same image is mirrored to GitHub Container Registry as `ghcr.io/peixotomdb/deadletter`, with the same tags.

### From source

Requires **Go 1.26+**. The UI needs **Node 20+** and **pnpm 9+**.

```bash
git clone https://github.com/peixotomdb/deadletter
cd deadletter

make build          # backend only; UI bundle is empty on a fresh clone
make all            # build the UI, embed it, build the binary (what releases do)
./deadletter up
```

Without `make all`, point `--ui-dir` at a built export (`cd deadletter-ui && pnpm install && pnpm build`, then `--ui-dir deadletter-ui/out`),
or run the UI in dev mode with `pnpm dev` on port 3000 against the API on 8025.

## First run & updates

On the first launch in a fresh directory, `deadletter up` detects a missing config and drops you into an interactive setup:

```console
$ deadletter up
📮 deadletter setup (first run)

Press Enter for defaults shown in [brackets].

Use recommended defaults? (emails + webhooks, no Kafka/Redis) [Y/n]:
✓ wrote deadletter-config.json
→ run deadletter up to start.
```

Hit Enter to accept the safe defaults (SMTP + webhooks on, Kafka/Redis off). Answer `n` once if you want to flip on Kafka or Redis and supply their addresses.
The wizard writes `deadletter-config.json` in the working directory. Re-run it any time with:

```bash
deadletter init          # refuses to overwrite; pass --force to redo
deadletter init --force
```

Headless environments (Docker, CI, piped stdin) skip the wizard and start with defaults. On the very first boot against a data directory, deadletter opens the UI in your browser once; a marker file in the data directory stops it from doing so again.

### In-place updates

```bash
deadletter update          # fetch latest release, verify sha256, swap the binary
deadletter update --check  # just report what's available
```

The updater downloads the release tarball for your OS/arch, verifies it against the published `checksums.txt`, and atomically replaces the running binary.
If the install path needs root (`/usr/local/bin`), re-run with `sudo deadletter update`. Homebrew users can keep using `brew upgrade deadletter`.

deadletter never checks for updates on its own. The GitHub releases API is only contacted when you run `deadletter update` or press **Check for updates** in the UI settings.

## Quick start

```bash
# start everything on default ports
deadletter up

# point at real infrastructure
deadletter up --smtp :1025 --kafka :9092 --redis :6379

# custom HTTP port + data directory
deadletter up --http :9000 --data-dir /var/lib/deadletter
```

Then:

- Point your app's SMTP client at **`localhost:1025`**. No TLS, no auth required.
- Open the UI at **http://localhost:8025**.
- Fire webhooks at **`http://localhost:8025/webhooks/anything`**. Captured with full body and headers.
- Browse Kafka topics and consumer-group lag from the Kafka tab.
- Tail Redis pub/sub channels and scan keys from the Redis tab.

## CLI

### `deadletter` (capture server)

```
deadletter up [flags]            start the capture server (default)
deadletter init [--force]        interactive first-run setup
deadletter update [--check]      fetch and install the latest release
deadletter version               print version
deadletter help                  show inline help

Flags (for 'up'):
  --smtp ADDR                 SMTP listen address       (default :1025)
  --http ADDR                 HTTP API + UI address     (default :8025)
  --kafka BROKERS             Kafka brokers (comma-separated)
  --redis ADDR                Redis address
  --data-dir PATH             where to store captures   (default ./data)
  --config-path PATH          persisted JSON config     (default ./deadletter-config.json)
  --ui-dir PATH               static UI assets path     (env: DEADLETTER_UI_DIR)
  --http-allow-origins LIST   CORS allowlist            (default *)
  --no-color                  disable ANSI boot output
  --quiet                     silence boot bullet lines
```

Legacy single-dash `-addr` / `-http-addr` flags still work for Docker-image back-compat.

### `deadletterctl` (companion CLI)

```
deadletterctl list                      # list captured emails
deadletterctl show <id>                 # pretty-print an email as JSON
deadletterctl replay <id>               # trigger replay through configured target
deadletterctl export <id> eml|json      # write to <id>.eml or <id>.json

# Configure via env: DEADLETTER_API=http://host:8025
```

## macOS menu bar app

`deadletter-menu` is a small menu bar companion shipped in the macOS release archives (and installed by the Homebrew formula). It polls the local API and gives you:

- Online/offline status, captured count and uptime at a glance.
- The five most recent emails, one click to open each.
- Shortcuts to the Inbox, Kafka, Redis and Webhooks views.
- **Send Test Email**, copy SMTP/HTTP addresses, open the log file.
- **Restart Backend** (wraps `brew services restart deadletter`).

```bash
deadletter-menu &                      # defaults to http://localhost:8025
DEADLETTER_API_URL=http://localhost:9000 deadletter-menu &
```

It is macOS only (it uses Cocoa through `fyne.io/systray`, so it needs CGO), which is why releases are built on a macOS runner.

## Configuration

Three layers, with **precedence: CLI flag > env var > config file > built-in default**.

### Config file (`deadletter-config.json`)

Auto-created on first run, auto-persisted when you change settings in the UI.

```json
{
  "replay": {
    "enabled": false,
    "host": "localhost",
    "port": 1025,
    "helo": "deadletter",
    "timeout_seconds": 30
  },
  "retention": { "minutes": 4320 },
  "kafka": {
    "brokers": ["localhost:9092"],
    "sasl": { "enabled": false, "mechanism": "PLAIN", "username": "", "password": "" },
    "tls": { "enabled": false, "insecure_skip_verify": false },
    "schema_registry_url": "http://localhost:8081"
  },
  "redis": { "addr": "localhost:6379", "password": "", "db": 0 },
  "webhook": {
    "forward": { "enabled": false, "target_url": "", "timeout_seconds": 30, "retry_count": 0, "retry_delay_ms": 1000 },
    "response": { "status_code": 200, "body": "" },
    "verification_secret": ""
  }
}
```

### Environment variables

| Var | Purpose |
|---|---|
| `DEADLETTER_VERSION` | Version label shown in UI/API (build-time override) |
| `DEADLETTER_UI_DIR` | Static UI assets path (alternative to `--ui-dir`) |
| `DEADLETTER_API` | API base URL for `deadletterctl` |
| `DEADLETTER_API_URL` | API base URL for `deadletter-menu` |
| `KAFKA_BROKERS` | Comma-separated brokers (overrides config file) |
| `SCHEMA_REGISTRY_URL` | Schema Registry base URL |
| `REDIS_ADDR` | Redis host:port |
| `REDIS_PASSWORD` | Redis password |
| `NO_COLOR` | Disable ANSI colors in boot output |

### Ports

| Port | Protocol | What |
|---|---|---|
| `1025` | SMTP | Mail sink (listens) |
| `8025` | HTTP | API + UI + webhook catch-all + SSE (listens) |
| `9092` | Kafka | Outbound connection (deadletter is a client) |
| `8081` | HTTP | Schema Registry (outbound) |
| `6379` | Redis | Outbound connection |

## Architecture

```mermaid
flowchart TB
  app["your app · tests · workers"]
  smtp["SMTP server\n:1025"]
  wh["webhook capture\n/webhooks/*"]
  core["filesystem saver + in-memory index + event bus"]
  replay["replay service"]
  retention["retention manager"]
  api["HTTP API (Gin)\n:8025"]
  kafka["Kafka client\nsegmentio/kafka-go"]
  redis["Redis client\ngo-redis"]
  ui["SSE + embedded UI\nNext.js static export"]

  app -- SMTP --> smtp
  app -- HTTP --> wh
  smtp --> core
  wh --> core
  core --> replay
  core --> retention
  core --> api
  api --> kafka
  api --> redis
  api --> ui
```

**Key runtime facts**

- Filesystem is the source of truth: raw `.eml` + sidecar `.json` per message. Index rebuilds from disk on startup.
- In-memory index is for lookup and metrics only. Kill the process and state reloads intact.
- Event bus fans out to SSE streams. No websockets, no external queue.
- Kafka/Redis connections are lazy. SMTP and webhook capture work without them.
- No CGO in the server binary. Static binary. Distroless Docker image.

## Feature reference

### SMTP capture

- Standard SMTP on `:1025`, no auth, no TLS by default.
- Parses MIME multipart, decodes charsets, sanitizes HTML for safe browser preview. The raw `.eml` is always preserved.
- Duplicate detection on `(sender, subject)` within the runtime window.
- **Replay** (opt-in): re-sends the stored raw email through a configured SMTP target, with per-message count and last-replayed timestamp.
- **Send-test** endpoint for smoke-checking without a real MTA: `POST /emails/send-test`.

### Kafka workspace

- Brokers overview, cluster metadata.
- Topic list with create/delete, per-topic stats (partitions, message count, bytes).
- Message browser: filter by partition/offset/limit, case-insensitive search across key and value.
- **Live tail over SSE** for any topic-partition.
- Message production with headers.
- Consumer-group list with per-partition lag, offset reset to earliest/latest.
- **Schema Registry**: list subjects, fetch versions, register schemas, delete subjects. Confluent wire-format decode (AVRO, JSON, PROTOBUF).
- Auth: SASL `PLAIN` / `SCRAM-SHA-256` / `SCRAM-SHA-512`, TLS with optional skip-verify.

### Redis workspace

- Server info card: version, mode, connected clients, memory, uptime.
- Database list with key counts.
- Pub/Sub: list active channels, publish, **live subscribe over SSE** to channels or patterns.
- Key browser: `SCAN` by pattern with count/limit.

### Webhook inbox

- Generic catch-all at `/webhooks/*`. Accepts any HTTP verb, any path.
- Stores raw body, all headers, path, method, query, source IP, timestamp.
- Searchable index with total requests and bytes metrics.
- **Standard Webhooks** signature verification when a secret is configured (`webhook-id` / `webhook-timestamp` / `webhook-signature` headers).
- Configurable response (status code and body) so the sender sees what you want it to see.
- **Replay** to a configured upstream with retry count and delay.
- Optional forward-on-receive for local-to-remote proxying.

### Web UI

Next.js 16 + React 19, Radix UI, Tailwind CSS 4. Statically exported and embedded in the Go binary with `//go:embed`, so there is no Node runtime in production.

| Route | What |
|---|---|
| `/` | Dashboard with live traffic counters |
| `/emails` | Inbox with search, rendered + raw preview, replay, export `.eml` / `.json` |
| `/kafka` | Brokers, topics, messages, consumers, schemas, live tail |
| `/redis` | Server info, channels, pub/sub stream, key browser |
| `/webhooks` | Requests with headers, body, signature status, replay controls |

Global: dark/light theme, sound on new message, command palette (`⌘K`), settings modal for Kafka/Redis/replay/retention/webhooks and a manual update check.

## HTTP API

The full OpenAPI document is served by the running binary at `GET /openapi.yaml` and lives in [`docs/openapi.yaml`](./docs/openapi.yaml).
Selected endpoints. Everything is JSON; nothing requires auth on a local bind.

**Health & events**

```
GET  /health
GET  /events                          # SSE feed of every bus event (see below)
GET  /openapi.yaml                    # the full OpenAPI 3.1 document
```

**Emails**

```
GET  /emails                          # list
GET  /emails/:id                      # metadata + parsed body
GET  /emails/:id/raw                  # raw .eml bytes
POST /emails/send-test                # quick sanity check
```

**Replay & retention**

```
GET  /config/replay | PUT
POST /replay                          # body: {"id":"..."}
GET  /config/retention | PUT
POST /retention/cleanup               # respect policy
POST /retention/cleanup/all           # wipe everything
```

**Kafka**

```
GET  /kafka/config | PUT
GET  /kafka/brokers
GET  /kafka/topics | POST | DELETE /kafka/topics/:name
GET  /kafka/topics/:name/messages?partition=&offset=&limit=
POST /kafka/topics/:name/messages
GET  /kafka/topics/:name/tail         # SSE
GET  /kafka/consumers | /kafka/consumers/:groupId
POST /kafka/consumers/:groupId/reset   # body: {"to":"earliest"|"latest"}
GET  /kafka/schemas
GET  /kafka/schemas/:subject | POST | DELETE
POST /kafka/deserialize
```

**Redis**

```
GET  /redis/config | PUT
GET  /redis/info
GET  /redis/databases
GET  /redis/channels
POST /redis/publish                   # body: {"channel":"...","message":"..."}
GET  /redis/subscribe/:channel        # SSE, channel or pattern
GET  /redis/subscribe                 # SSE, every channel
GET  /redis/keys?pattern=&limit=
```

**Webhooks**

```
GET  /webhook/requests | /webhook/requests/:id
POST /webhook/replay
GET  /webhook/config | PUT
POST /webhook/cleanup
GET  /webhook/events                  # SSE, webhook events only
GET|POST|PUT|PATCH|DELETE /webhooks/*path   # catch-all, stored as a capture
```

**Updates**

```
GET  /update/check                    # compares running version with the latest release
POST /update/apply                    # in-place update (same as `deadletter update`)
```

## Server-Sent Events

Every live view in the UI reads one feed, `GET /events`. The server writes plain `data:` lines (no `event:` field),
so consume it with `EventSource.onmessage` or `curl -N`. Each line is a JSON object with `type`, `timestamp` and `payload`:

```
data: {"type":"email.received","timestamp":"2026-12-25T16:57:20Z","payload":{"id":"165720-…","from":"qa@example.test","subject":"Build completed"}}
data: {"type":"webhook.received","timestamp":"…","payload":{"id":"wh-165339-…","method":"POST","path":"/stripe/payment_intent"}}
data: {"type":"kafka.message.received","timestamp":"…","payload":{"topic":"orders.created","partition":0,"offset":42,"key":"k-1001"}}
data: {"type":"retention.cleanup","timestamp":"…","payload":{"scope":"retention","retention_minutes":4320,"deleted":14,"freed_bytes":1048576,"ids":["…"]}}
```

Kafka tails (`/kafka/topics/:name/tail`), Redis subscriptions (`/redis/subscribe`) and the webhook-only feed (`/webhook/events`)
are separate streams with their own payloads. The complete list of event types and payload keys is in [`docs/openapi.yaml`](./docs/openapi.yaml).

## Data model

Captures are laid out deterministically on disk:

```
data/
├── 2026-04-18/
│   ├── 14-02-18-123456789.eml        # raw RFC 5322 message
│   └── 14-02-18-123456789.json       # metadata + parsed mirror
└── webhooks/
    └── 2026-04-18/
        └── 14-03-01-987654321.json   # request dump
```

The JSON sidecar holds envelope, parsed headers, body parts with charset, size, received_at, `last_replayed`, `replay_count` and a duplicate flag.
The `.eml` is immutable; only the sidecar mutates (replay bookkeeping, flag toggles).

## Traffic generators

[`examples/`](./examples) ships a few Python helpers for smoke tests and demos. Synthetic data only.

- [send_email.py](./examples/send_email.py): one or more HTML emails to the SMTP sink
- [send_email_ST.py](./examples/send_email_ST.py): stress test with parallel workers at a chosen rate
- [send_kafka.py](./examples/send_kafka.py): Kafka producer with AVRO samples
- [mailer-python/](./examples/mailer-python): templated campaign mailer with a fake recipient list

```bash
python3 examples/send_email.py --port 1025 --count 10
```

## Repository layout

```
cmd/
  deadletter/        # main server binary
  deadletterctl/     # companion CLI
  deadletter-menu/   # macOS menu bar companion
internal/
  banner/            # pretty boot output
  config/            # JSON config store
  events/            # in-process event bus
  firstrun/          # open the UI once on first boot
  httpapi/           # Gin handlers (email, kafka, redis, webhook, update)
  kafka/             # kafka-go wrapper + schema registry client
  redis/             # go-redis wrapper + pub/sub
  replay/            # SMTP replay service
  retention/         # background cleanup
  smtp/              # SMTP server
  storage/           # filesystem saver + in-memory index
  ui/                # //go:embed of the built UI
  update/            # self-updater
  webhook/           # webhook store, forwarder, signature verification
  wizard/            # first-run setup
deadletter-ui/       # Next.js 16 app (static export)
examples/            # Python traffic generators
docs/screenshots/    # images used in this README
Makefile             # build / ui / ui-sync / test shortcuts
install.sh           # curl | bash installer
Dockerfile           # distroless multi-stage
docker-compose.yml   # full stack (deadletter + kafka + schema registry + redis)
.goreleaser.yml      # release pipeline (binaries, Homebrew tap)
```

### Release pipeline

Every push to `main` with a `feat:` or `fix:` commit is tagged automatically (`.github/workflows/tag.yml`). The tag triggers GoReleaser on a macOS runner,
which builds the UI, embeds it, cross-compiles `deadletter` and `deadletterctl` for darwin/linux/windows, builds `deadletter-menu` for darwin, packages
`.deb` and `.rpm` for linux, publishes the archives and checksums to the [tap repository](https://github.com/deadletter-engine/homebrew-deadletter),
updates the Homebrew formula and pushes the multi-arch Docker image to Docker Hub and GHCR.

`checksums.txt` is signed with cosign (keyless, against the GitHub Actions OIDC identity of this repository's workflow) and every archive ships
with an SBOM (`<archive>.sbom.json`, SPDX JSON) generated by syft. To verify the checksums before trusting them:

```bash
cosign verify-blob --bundle checksums.txt.sigstore.json --certificate-identity-regexp 'https://github.com/peixotomdb/DeadLetter' --certificate-oidc-issuer https://token.actions.githubusercontent.com checksums.txt
```

## Operational notes

- **Safe by default.** Replay and webhook forwarding are both disabled on a fresh install. Nothing leaves the host until explicitly enabled.
- **Disk pressure.** Retention defaults to 3 days (`4320` minutes). `POST /retention/cleanup/all` wipes everything; the UI has the button.
- **CORS.** `*` by default. In shared dev environments set `--http-allow-origins http://localhost:3000,https://dev.internal`.
- **No auth.** deadletter assumes a trusted local bind. Don't expose `:8025` to the public internet without a reverse proxy and an auth layer.
- **No telemetry.** No phone-home, no analytics. The only outbound call deadletter ever makes on its own behalf is the update check you trigger.

## What deadletter is not

- **Not a production MTA.** It captures; it doesn't deliver to the real internet. Replay is for re-sending into another sink.
- **Not a Kafka cluster.** It's a client. It needs brokers to browse.
- **Not a long-term archive.** Retention is a hard TTL. Ship to S3 or a proper message warehouse if you need compliance.
- **Not multi-tenant.** One user, one host, one UI. That's the point.

## Contributing

Issues and pull requests are welcome. See [CONTRIBUTING.md](./CONTRIBUTING.md) for the dev setup, checks and commit conventions,
and [SECURITY.md](./SECURITY.md) for reporting security problems.

```bash
make test        # go vet, gofmt check, go test
make all         # full build with the UI embedded
```

## License

[MIT](./LICENSE) © 2025 Luís Peixoto
