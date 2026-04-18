// deadletter-menu is a macOS menu-bar companion for the deadletter backend.
// It polls the HTTP API for liveness + basic metrics and offers quick actions
// (open UI, copy SMTP addr, restart brew service, quit).
package main

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"os"
	"os/exec"
	"runtime"
	"strings"
	"sync"
	"time"

	"fyne.io/systray"
)

const (
	defaultAPIURL    = "http://localhost:8025"
	pollInterval     = 5 * time.Second
	pollTimeout      = 2 * time.Second
	titleRunning     = "✉"
	titleOffline     = "✉⚠"
	brewServiceName  = "deadletter"
)

type healthSnapshot struct {
	Version string          `json:"version"`
	SMTP    componentStatus `json:"smtp"`
	HTTP    componentStatus `json:"http"`
	Metrics metrics         `json:"metrics"`
}

type componentStatus struct {
	Addr string `json:"addr"`
}

type metrics struct {
	TotalEmails int `json:"total_emails"`
}

var (
	apiURL string

	mu       sync.Mutex
	snapshot healthSnapshot
	online   bool

	mStatus  *systray.MenuItem
	mOpen    *systray.MenuItem
	mSmtp    *systray.MenuItem
	mRestart *systray.MenuItem
	mVersion *systray.MenuItem
	mQuit    *systray.MenuItem
)

func main() {
	apiURL = strings.TrimRight(envOr("DEADLETTER_API_URL", defaultAPIURL), "/")
	systray.Run(onReady, onExit)
}

func onReady() {
	systray.SetTitle(titleOffline)
	systray.SetTooltip("deadletter")

	mStatus = systray.AddMenuItem("status: checking…", "")
	mStatus.Disable()
	systray.AddSeparator()

	mOpen = systray.AddMenuItem("Open UI", "Open deadletter UI in browser")
	mSmtp = systray.AddMenuItem("SMTP: —", "Click to copy SMTP address")
	systray.AddSeparator()

	mRestart = systray.AddMenuItem("Restart backend", "brew services restart deadletter")
	systray.AddSeparator()

	mVersion = systray.AddMenuItem("version: —", "")
	mVersion.Disable()
	mQuit = systray.AddMenuItem("Quit", "Exit menu bar (backend keeps running)")

	ctx, cancel := context.WithCancel(context.Background())
	go pollLoop(ctx)
	go handleClicks(ctx, cancel)
}

func onExit() {}

func handleClicks(ctx context.Context, cancel context.CancelFunc) {
	for {
		select {
		case <-ctx.Done():
			return
		case <-mOpen.ClickedCh:
			_ = openURL(apiURL)
		case <-mSmtp.ClickedCh:
			mu.Lock()
			addr := snapshot.SMTP.Addr
			mu.Unlock()
			if addr != "" {
				_ = copyToClipboard(addr)
			}
		case <-mRestart.ClickedCh:
			_ = exec.Command("brew", "services", "restart", brewServiceName).Start()
		case <-mQuit.ClickedCh:
			cancel()
			systray.Quit()
			return
		}
	}
}

func pollLoop(ctx context.Context) {
	tick := time.NewTicker(pollInterval)
	defer tick.Stop()
	poll()
	for {
		select {
		case <-ctx.Done():
			return
		case <-tick.C:
			poll()
		}
	}
}

func poll() {
	client := &http.Client{Timeout: pollTimeout}
	resp, err := client.Get(apiURL + "/health")
	if err != nil {
		setOffline()
		return
	}
	defer resp.Body.Close()
	if resp.StatusCode >= 400 {
		setOffline()
		return
	}
	var h healthSnapshot
	if err := json.NewDecoder(resp.Body).Decode(&h); err != nil {
		setOffline()
		return
	}
	setOnline(h)
}

func setOffline() {
	mu.Lock()
	online = false
	mu.Unlock()
	systray.SetTitle(titleOffline)
	mStatus.SetTitle("status: offline")
	mOpen.Disable()
	mSmtp.Disable()
}

func setOnline(h healthSnapshot) {
	mu.Lock()
	snapshot = h
	online = true
	mu.Unlock()

	systray.SetTitle(titleRunning)
	mStatus.SetTitle(fmt.Sprintf("status: running · %d captured", h.Metrics.TotalEmails))
	mOpen.Enable()

	if h.SMTP.Addr != "" {
		mSmtp.SetTitle(fmt.Sprintf("SMTP: %s", h.SMTP.Addr))
		mSmtp.Enable()
	}
	if h.Version != "" {
		mVersion.SetTitle(fmt.Sprintf("version: %s", h.Version))
	}
}

func openURL(url string) error {
	switch runtime.GOOS {
	case "darwin":
		return exec.Command("open", url).Start()
	case "windows":
		return exec.Command("rundll32", "url.dll,FileProtocolHandler", url).Start()
	default:
		return exec.Command("xdg-open", url).Start()
	}
}

func copyToClipboard(s string) error {
	switch runtime.GOOS {
	case "darwin":
		cmd := exec.Command("pbcopy")
		cmd.Stdin = strings.NewReader(s)
		return cmd.Run()
	case "linux":
		cmd := exec.Command("xclip", "-selection", "clipboard")
		cmd.Stdin = strings.NewReader(s)
		return cmd.Run()
	}
	return nil
}

func envOr(key, fallback string) string {
	if v := strings.TrimSpace(os.Getenv(key)); v != "" {
		return v
	}
	return fallback
}
