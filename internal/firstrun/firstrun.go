// Package firstrun opens the UI in the default browser the first time
// deadletter boots against a given data directory. A marker file in the data
// dir suppresses opens on subsequent restarts so brew service reloads don't
// spam the browser.
package firstrun

import (
	"net"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"time"
)

const markerFile = ".first-run"

// OpenOnce waits for httpAddr to accept connections, then opens url in the
// default browser and writes the first-run marker. If the marker already
// exists, the call is a no-op. All failures are swallowed — first-run
// convenience must never break headless / CI boots.
func OpenOnce(dataDir, httpAddr, url string) {
	if dataDir == "" || url == "" {
		return
	}
	marker := filepath.Join(dataDir, markerFile)
	if _, err := os.Stat(marker); err == nil {
		return
	}
	if !waitReady(httpAddr, 5*time.Second) {
		return
	}
	if err := openURL(url); err != nil {
		return
	}
	_ = os.MkdirAll(dataDir, 0o755)
	_ = os.WriteFile(marker, []byte(time.Now().UTC().Format(time.RFC3339)+"\n"), 0o644)
}

func waitReady(addr string, timeout time.Duration) bool {
	host := addr
	if strings.HasPrefix(host, ":") {
		host = "127.0.0.1" + host
	}
	deadline := time.Now().Add(timeout)
	for time.Now().Before(deadline) {
		c, err := net.DialTimeout("tcp", host, 200*time.Millisecond)
		if err == nil {
			c.Close()
			return true
		}
		time.Sleep(100 * time.Millisecond)
	}
	return false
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
