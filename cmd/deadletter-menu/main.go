// deadletter-menu is a macOS menu-bar companion for the deadletter backend.
package main

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"sync"
	"time"

	"fyne.io/systray"
)

const (
	defaultAPIURL   = "http://localhost:8025"
	pollInterval    = 4 * time.Second
	pollTimeout     = 2 * time.Second
	brewServiceName = "deadletter"
	recentSlots     = 5
)

type healthSnapshot struct {
	Version       string          `json:"version"`
	UptimeSeconds int64           `json:"uptime_seconds"`
	SMTP          componentStatus `json:"smtp"`
	HTTP          componentStatus `json:"http"`
	Metrics       metrics         `json:"metrics"`
}

type componentStatus struct {
	Addr string `json:"addr"`
}

type metrics struct {
	TotalEmails int `json:"total_emails"`
	TotalBytes  int `json:"total_bytes"`
}

type emailListResp struct {
	Items []emailRecord `json:"items"`
}

type emailRecord struct {
	Immutable struct {
		ID         string                `json:"id"`
		ReceivedAt time.Time             `json:"received_at"`
		Envelope   struct{ From string } `json:"envelope"`
		Headers    map[string]string     `json:"headers"`
	} `json:"immutable"`
}

var (
	apiURL string

	mu          sync.Mutex
	snapshot    healthSnapshot
	online      bool
	recent      []emailRecord
	lastTopID   string
	unreadCount int

	mHeader   *systray.MenuItem
	mStatus   *systray.MenuItem
	mEmails   *systray.MenuItem
	mUptime   *systray.MenuItem
	mRecent   *systray.MenuItem
	mRecents  [recentSlots]*systray.MenuItem
	mOpen     *systray.MenuItem
	mKafka    *systray.MenuItem
	mRedis    *systray.MenuItem
	mWebhooks *systray.MenuItem
	mSend     *systray.MenuItem
	mSmtp     *systray.MenuItem
	mHttp     *systray.MenuItem
	mLogs     *systray.MenuItem
	mRestart  *systray.MenuItem
	mQuit     *systray.MenuItem
)

func main() {
	apiURL = strings.TrimRight(envOr("DEADLETTER_API_URL", defaultAPIURL), "/")
	systray.Run(onReady, onExit)
}

func onReady() {
	systray.SetTemplateIcon(iconOffline, iconOffline)
	systray.SetTooltip("deadletter")

	mHeader = systray.AddMenuItem("deadletter", "")
	mHeader.Disable()
	mStatus = systray.AddMenuItem("Offline", "")
	mStatus.SetIcon(statusIconDown)
	mStatus.Disable()
	systray.AddSeparator()

	mEmails = systray.AddMenuItem("—  emails captured", "")
	mEmails.Disable()
	mUptime = systray.AddMenuItem("uptime:  —", "")
	mUptime.Disable()
	systray.AddSeparator()

	mRecent = systray.AddMenuItem("Recent", "Recently captured emails")
	mRecent.SetIcon(sectionRecent)
	for i := range mRecents {
		mRecents[i] = mRecent.AddSubMenuItem("—", "")
		mRecents[i].Disable()
	}
	mRecent.Disable()
	systray.AddSeparator()

	mOpen = systray.AddMenuItem("Inbox", "Open deadletter inbox")
	mOpen.SetIcon(sectionInbox)
	mOpen.Disable()
	mKafka = systray.AddMenuItem("Kafka", "Open Kafka view")
	mKafka.SetIcon(sectionKafka)
	mKafka.Disable()
	mRedis = systray.AddMenuItem("Redis", "Open Redis view")
	mRedis.SetIcon(sectionRedis)
	mRedis.Disable()
	mWebhooks = systray.AddMenuItem("Webhooks", "Open Webhooks view")
	mWebhooks.SetIcon(sectionWebhooks)
	mWebhooks.Disable()
	systray.AddSeparator()

	mSend = systray.AddMenuItem("Send Test Email", "POST /emails/send-test")
	mSend.SetIcon(sectionSend)
	mSend.Disable()
	mSmtp = systray.AddMenuItem("Copy SMTP address", "")
	mSmtp.SetIcon(sectionSMTP)
	mSmtp.Disable()
	mHttp = systray.AddMenuItem("Copy HTTP address", "")
	mHttp.SetIcon(sectionHTTP)
	mHttp.Disable()
	systray.AddSeparator()

	mLogs = systray.AddMenuItem("View Logs", "Open log file in Console")
	mLogs.SetIcon(sectionLogs)
	mRestart = systray.AddMenuItem("Restart Backend", "brew services restart deadletter")
	mRestart.SetIcon(sectionRestart)
	systray.AddSeparator()

	mQuit = systray.AddMenuItem("Quit", "Exit menu bar (backend keeps running)")
	mQuit.SetIcon(sectionQuit)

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
			clearUnread()
		case <-mKafka.ClickedCh:
			_ = openURL(apiURL + "/kafka")
		case <-mRedis.ClickedCh:
			_ = openURL(apiURL + "/redis")
		case <-mWebhooks.ClickedCh:
			_ = openURL(apiURL + "/webhooks")
		case <-mSend.ClickedCh:
			go sendTestEmail()
		case <-mSmtp.ClickedCh:
			mu.Lock()
			addr := snapshot.SMTP.Addr
			mu.Unlock()
			if addr != "" {
				_ = copyToClipboard(prettyAddr(addr))
			}
		case <-mHttp.ClickedCh:
			mu.Lock()
			addr := snapshot.HTTP.Addr
			mu.Unlock()
			if addr != "" {
				_ = copyToClipboard(prettyAddr(addr))
			}
		case <-mLogs.ClickedCh:
			_ = openLogs()
		case <-mRestart.ClickedCh:
			_ = exec.Command("brew", "services", "restart", brewServiceName).Start()
		case <-mRecents[0].ClickedCh:
			_ = openURL(apiURL)
			clearUnread()
		case <-mRecents[1].ClickedCh:
			_ = openURL(apiURL)
			clearUnread()
		case <-mRecents[2].ClickedCh:
			_ = openURL(apiURL)
			clearUnread()
		case <-mRecents[3].ClickedCh:
			_ = openURL(apiURL)
			clearUnread()
		case <-mRecents[4].ClickedCh:
			_ = openURL(apiURL)
			clearUnread()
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
	emails := fetchRecent(client)
	setOnline(h, emails)
}

func fetchRecent(client *http.Client) []emailRecord {
	resp, err := client.Get(apiURL + "/emails")
	if err != nil {
		return nil
	}
	defer resp.Body.Close()
	if resp.StatusCode >= 400 {
		return nil
	}
	var list emailListResp
	if err := json.NewDecoder(resp.Body).Decode(&list); err != nil {
		return nil
	}
	if len(list.Items) > recentSlots {
		return list.Items[:recentSlots]
	}
	return list.Items
}

func setOffline() {
	mu.Lock()
	online = false
	mu.Unlock()
	systray.SetTemplateIcon(iconOffline, iconOffline)
	mHeader.SetTitle("deadletter")
	mStatus.SetTitle("Offline")
	mStatus.SetIcon(statusIconDown)
	mEmails.SetTitle("—  emails captured")
	mUptime.SetTitle("uptime:  —")
	mOpen.Disable()
	mKafka.Disable()
	mRedis.Disable()
	mWebhooks.Disable()
	mSend.Disable()
	mSmtp.Disable()
	mSmtp.SetTitle("Copy SMTP address")
	mHttp.Disable()
	mHttp.SetTitle("Copy HTTP address")
	mRecent.Disable()
	for _, r := range mRecents {
		r.SetTitle("—")
		r.Disable()
	}
}

func setOnline(h healthSnapshot, emails []emailRecord) {
	mu.Lock()
	snapshot = h
	online = true
	recent = emails

	newTop := ""
	if len(emails) > 0 {
		newTop = emails[0].Immutable.ID
	}
	if lastTopID == "" {
		lastTopID = newTop
	} else if newTop != "" && newTop != lastTopID {
		added := 0
		for _, e := range emails {
			if e.Immutable.ID == lastTopID {
				break
			}
			added++
		}
		unreadCount += added
		lastTopID = newTop
	}
	unread := unreadCount
	mu.Unlock()

	if unread > 0 {
		systray.SetTemplateIcon(iconUnread, iconUnread)
		mStatus.SetIcon(statusIconIdle)
		mStatus.SetTitle(fmt.Sprintf("Running  ·  %d new", unread))
	} else {
		systray.SetTemplateIcon(iconOnline, iconOnline)
		mStatus.SetIcon(statusIconRunning)
		mStatus.SetTitle("Running")
	}

	if h.Version != "" {
		mHeader.SetTitle("deadletter " + h.Version)
	} else {
		mHeader.SetTitle("deadletter")
	}
	mEmails.SetTitle(fmt.Sprintf("%d  emails  ·  %s", h.Metrics.TotalEmails, humanBytes(h.Metrics.TotalBytes)))
	mUptime.SetTitle("uptime:  " + humanDuration(h.UptimeSeconds))
	mOpen.Enable()
	mKafka.Enable()
	mRedis.Enable()
	mWebhooks.Enable()
	mSend.Enable()

	if h.SMTP.Addr != "" {
		mSmtp.SetTitle("Copy SMTP:  " + prettyAddr(h.SMTP.Addr))
		mSmtp.Enable()
	}
	if h.HTTP.Addr != "" {
		mHttp.SetTitle("Copy HTTP:  " + prettyAddr(h.HTTP.Addr))
		mHttp.Enable()
	}

	if len(emails) > 0 {
		mRecent.Enable()
		for i, slot := range mRecents {
			if i < len(emails) {
				slot.SetTitle(formatRecent(emails[i]))
				slot.Enable()
			} else {
				slot.SetTitle("—")
				slot.Disable()
			}
		}
	} else {
		mRecent.Disable()
		for _, r := range mRecents {
			r.SetTitle("—")
			r.Disable()
		}
	}
}

func clearUnread() {
	mu.Lock()
	unreadCount = 0
	mu.Unlock()
	if online {
		systray.SetTemplateIcon(iconOnline, iconOnline)
		mStatus.SetIcon(statusIconRunning)
		mStatus.SetTitle("Running")
	}
}

func formatRecent(e emailRecord) string {
	subj := firstNonEmpty(e.Immutable.Headers["Subject"], e.Immutable.Headers["subject"], "(no subject)")
	from := e.Immutable.Envelope.From
	if from == "" {
		from = firstNonEmpty(e.Immutable.Headers["From"], e.Immutable.Headers["from"], "?")
	}
	subj = truncate(subj, 40)
	from = truncate(from, 28)
	return fmt.Sprintf("%s  —  %s", subj, from)
}

func firstNonEmpty(vals ...string) string {
	for _, v := range vals {
		if strings.TrimSpace(v) != "" {
			return v
		}
	}
	return ""
}

func truncate(s string, n int) string {
	s = strings.TrimSpace(s)
	if len(s) <= n {
		return s
	}
	return s[:n-1] + "…"
}

func sendTestEmail() {
	req, _ := http.NewRequest(http.MethodPost, apiURL+"/emails/send-test", bytes.NewReader([]byte("{}")))
	req.Header.Set("Content-Type", "application/json")
	client := &http.Client{Timeout: 5 * time.Second}
	resp, err := client.Do(req)
	if err != nil {
		return
	}
	_ = resp.Body.Close()
}

func prettyAddr(a string) string {
	if strings.HasPrefix(a, ":") {
		return "localhost" + a
	}
	return a
}

func humanBytes(n int) string {
	const unit = 1024
	if n < unit {
		return fmt.Sprintf("%d B", n)
	}
	div, exp := int64(unit), 0
	for v := int64(n) / unit; v >= unit; v /= unit {
		div *= unit
		exp++
	}
	return fmt.Sprintf("%.1f %ciB", float64(n)/float64(div), "KMGTPE"[exp])
}

func humanDuration(sec int64) string {
	if sec < 60 {
		return fmt.Sprintf("%ds", sec)
	}
	h := sec / 3600
	m := (sec % 3600) / 60
	if h > 0 {
		return fmt.Sprintf("%dh %dm", h, m)
	}
	s := sec % 60
	return fmt.Sprintf("%dm %ds", m, s)
}

func openLogs() error {
	candidates := []string{
		"/opt/homebrew/var/log/deadletter.log",
		"/usr/local/var/log/deadletter.log",
	}
	for _, p := range candidates {
		if _, err := os.Stat(p); err == nil {
			return exec.Command("open", "-a", "Console", p).Start()
		}
	}
	for _, p := range candidates {
		dir := filepath.Dir(p)
		if _, err := os.Stat(dir); err == nil {
			return exec.Command("open", dir).Start()
		}
	}
	return nil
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
