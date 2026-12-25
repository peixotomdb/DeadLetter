# deadletter developer shortcuts.
#
#   make build        build ./deadletter (UI embedded if internal/ui/dist is populated)
#   make ui           build the Next.js static export into deadletter-ui/out
#   make ui-sync      copy deadletter-ui/out into internal/ui/dist for //go:embed
#   make ui-check     typecheck and build the UI (pnpm typecheck && pnpm build)
#   make openapi-sync copy internal/httpapi/openapi.yaml to docs/openapi.yaml
#   make all          ui + ui-sync + build  (what the release pipeline does)
#   make run          build and start with default ports
#   make test         go test + go vet + gofmt check
#   make docker       build the Docker image locally
#   make clean        remove build artifacts

VERSION  ?= $(shell git describe --tags --always --dirty 2>/dev/null || echo dev)
LDFLAGS  := -s -w -X main.defaultVersion=$(VERSION)
UI_DIR   := deadletter-ui
UI_DIST  := internal/ui/dist

.PHONY: all build build-ctl build-menu ui ui-sync ui-check openapi-sync run test fmt fmt-check vet docker clean

all: ui ui-sync build

build:
	CGO_ENABLED=0 go build -ldflags='$(LDFLAGS)' -o deadletter ./cmd/deadletter

build-ctl:
	CGO_ENABLED=0 go build -ldflags='-s -w' -o deadletterctl ./cmd/deadletterctl

# macOS only: fyne.io/systray needs CGO + Cocoa.
build-menu:
	CGO_ENABLED=1 go build -ldflags='-s -w' -o deadletter-menu ./cmd/deadletter-menu

ui:
	cd $(UI_DIR) && pnpm install --frozen-lockfile && NEXT_PUBLIC_DEADLETTER_VERSION=$(VERSION) pnpm build

ui-check:
	cd $(UI_DIR) && pnpm install --frozen-lockfile && pnpm typecheck && pnpm build

ui-sync:
	rm -rf $(UI_DIST) && mkdir -p $(UI_DIST) && cp -R $(UI_DIR)/out/. $(UI_DIST)/ && touch $(UI_DIST)/.gitkeep

# The OpenAPI document is embedded from internal/httpapi/openapi.yaml and
# served at GET /openapi.yaml. docs/openapi.yaml is a copy for GitHub readers.
openapi-sync:
	cp internal/httpapi/openapi.yaml docs/openapi.yaml

run: build
	./deadletter up

test: vet fmt-check
	go test ./...

vet:
	go vet ./...

fmt:
	gofmt -w ./cmd ./internal

fmt-check:
	@out=$$(gofmt -l ./cmd ./internal); if [ -n "$$out" ]; then echo "gofmt needed:"; echo "$$out"; exit 1; fi

docker:
	docker build --build-arg DEADLETTER_VERSION=$(VERSION) -t peixotomdb/deadletter:dev .

clean:
	rm -rf deadletter deadletterctl deadletter-menu dist $(UI_DIR)/out $(UI_DIR)/.next
	find $(UI_DIST) -mindepth 1 ! -name .gitkeep -delete
