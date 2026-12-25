// Package wizard runs a small interactive first-run setup.
//
// It writes a minimal deadletter-config.json and echoes a summary. No external
// deps — pure stdlib prompts, safe to run on dumb terminals.
package wizard

import (
	"bufio"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"strconv"
	"strings"
)

const (
	colorReset = "\x1b[0m"
	colorBold  = "\x1b[1m"
	colorGrey  = "\x1b[90m"
	colorCyan  = "\x1b[36m"
	colorGreen = "\x1b[32m"
)

// Result captures wizard answers in a form main.go can consume.
type Result struct {
	SMTPAddr  string
	HTTPAddr  string
	DataDir   string
	Kafka     KafkaAnswers
	Redis     RedisAnswers
	WrotePath string
}

// KafkaAnswers holds the Kafka choices made in the wizard.
type KafkaAnswers struct {
	Enabled bool
	Brokers string
}

// RedisAnswers holds the Redis choices made in the wizard.
type RedisAnswers struct {
	Enabled bool
	Addr    string
}

// Run prompts the user and writes a config file at path. If path already
// exists the wizard refuses to overwrite unless force is true.
func Run(in io.Reader, out io.Writer, path string, force bool) (Result, error) {
	if path == "" {
		path = "deadletter-config.json"
	}

	if !force {
		if _, err := os.Stat(path); err == nil {
			return Result{}, fmt.Errorf("config already exists at %s — delete or pass --force to overwrite", path)
		}
	}

	color := colorEnabled(out)
	fprintf(out, color, "%s📮 deadletter setup%s %s(first run)%s\n\n", colorBold, colorReset, colorGrey, colorReset)
	fprintf(out, color, "Press %sEnter%s for defaults shown in %s[brackets]%s.\n\n",
		colorBold, colorReset, colorGrey, colorReset)

	r := bufio.NewReader(in)

	// Fast path: accept all defaults (SMTP + webhooks, no Kafka/Redis).
	useDefaults, err := askYN(r, out, color, "Use recommended defaults? (emails + webhooks, no Kafka/Redis)", true)
	if err != nil {
		return Result{}, err
	}

	res := Result{
		SMTPAddr: ":1025",
		HTTPAddr: ":8025",
		DataDir:  "data",
	}

	if !useDefaults {
		res.Kafka.Enabled, err = askYN(r, out, color, "  Enable Kafka browser?", false)
		if err != nil {
			return Result{}, err
		}
		if res.Kafka.Enabled {
			res.Kafka.Brokers, err = askText(r, out, color, "    Kafka brokers", "localhost:9092")
			if err != nil {
				return Result{}, err
			}
		}

		res.Redis.Enabled, err = askYN(r, out, color, "  Enable Redis browser?", false)
		if err != nil {
			return Result{}, err
		}
		if res.Redis.Enabled {
			res.Redis.Addr, err = askText(r, out, color, "    Redis address", "localhost:6379")
			if err != nil {
				return Result{}, err
			}
		}

		res.SMTPAddr, err = askText(r, out, color, "  SMTP port", ":1025")
		if err != nil {
			return Result{}, err
		}
		res.HTTPAddr, err = askText(r, out, color, "  HTTP port", ":8025")
		if err != nil {
			return Result{}, err
		}
		res.DataDir, err = askText(r, out, color, "  Data directory", "data")
		if err != nil {
			return Result{}, err
		}
	}

	if err := writeConfig(path, res); err != nil {
		return res, err
	}
	res.WrotePath = path

	fprintf(out, color, "\n%s✓%s wrote %s%s%s\n", colorGreen, colorReset, colorBold, path, colorReset)
	fprintf(out, color, "%s→%s run %sdeadletter up%s to start.\n\n",
		colorCyan, colorReset, colorBold, colorReset)
	return res, nil
}

// writeConfig serializes a minimal Settings-shaped JSON.
func writeConfig(path string, r Result) error {
	cfg := map[string]any{
		"replay": map[string]any{
			"enabled":         false,
			"host":            "localhost",
			"port":            1025,
			"helo":            "deadletter",
			"timeout_seconds": 30,
		},
		"retention": map[string]any{"minutes": 3 * 24 * 60},
		"kafka": map[string]any{
			"brokers":             kafkaBrokers(r.Kafka),
			"sasl":                map[string]any{"enabled": false, "mechanism": "PLAIN"},
			"tls":                 map[string]any{"enabled": false, "insecure_skip_verify": false},
			"schema_registry_url": "",
		},
		"redis": map[string]any{
			"addr":     redisAddr(r.Redis),
			"password": "",
			"db":       0,
		},
		"webhook": map[string]any{
			"forward": map[string]any{
				"enabled":         false,
				"target_url":      "",
				"timeout_seconds": 30,
				"retry_count":     0,
				"retry_delay_ms":  1000,
			},
			"response": map[string]any{"status_code": 200, "body": `{"status":"ok"}`},
		},
	}

	data, err := json.MarshalIndent(cfg, "", "  ")
	if err != nil {
		return err
	}
	if dir := filepath.Dir(path); dir != "" && dir != "." {
		if err := os.MkdirAll(dir, 0o755); err != nil {
			return err
		}
	}
	return os.WriteFile(path, data, 0o644)
}

func kafkaBrokers(k KafkaAnswers) []string {
	if !k.Enabled {
		return []string{}
	}
	parts := strings.Split(k.Brokers, ",")
	out := make([]string, 0, len(parts))
	for _, p := range parts {
		if v := strings.TrimSpace(p); v != "" {
			out = append(out, v)
		}
	}
	return out
}

func redisAddr(r RedisAnswers) string {
	if !r.Enabled {
		return ""
	}
	return strings.TrimSpace(r.Addr)
}

// -- prompt helpers ---------------------------------------------------------

func askYN(r *bufio.Reader, out io.Writer, color bool, q string, defaultYes bool) (bool, error) {
	hint := "[Y/n]"
	if !defaultYes {
		hint = "[y/N]"
	}
	fprintf(out, color, "%s %s%s%s: ", q, colorGrey, hint, colorReset)
	line, err := readLine(r)
	if err != nil {
		return false, err
	}
	line = strings.ToLower(strings.TrimSpace(line))
	if line == "" {
		return defaultYes, nil
	}
	switch line {
	case "y", "yes":
		return true, nil
	case "n", "no":
		return false, nil
	default:
		return defaultYes, nil
	}
}

func askText(r *bufio.Reader, out io.Writer, color bool, q, def string) (string, error) {
	fprintf(out, color, "%s %s[%s]%s: ", q, colorGrey, def, colorReset)
	line, err := readLine(r)
	if err != nil {
		return "", err
	}
	line = strings.TrimSpace(line)
	if line == "" {
		return def, nil
	}
	return line, nil
}

func readLine(r *bufio.Reader) (string, error) {
	line, err := r.ReadString('\n')
	if err != nil && !errors.Is(err, io.EOF) {
		return "", err
	}
	return line, nil
}

func fprintf(w io.Writer, color bool, format string, args ...any) {
	if !color {
		format = stripANSI(format)
	}
	fmt.Fprintf(w, format, args...)
}

func stripANSI(s string) string {
	// Cheap strip: we only ever embed our own known escape sequences.
	for _, esc := range []string{colorReset, colorBold, colorGrey, colorCyan, colorGreen} {
		s = strings.ReplaceAll(s, esc, "")
	}
	return s
}

func colorEnabled(w io.Writer) bool {
	if os.Getenv("NO_COLOR") != "" {
		return false
	}
	f, ok := w.(*os.File)
	if !ok {
		return false
	}
	fi, err := f.Stat()
	if err != nil {
		return false
	}
	return (fi.Mode() & os.ModeCharDevice) != 0
}

// FormatSummary returns a short one-line summary for logs.
func (r Result) FormatSummary() string {
	enabled := []string{"SMTP", "webhooks"}
	if r.Kafka.Enabled {
		enabled = append(enabled, "kafka")
	}
	if r.Redis.Enabled {
		enabled = append(enabled, "redis")
	}
	return strings.Join(enabled, " + ")
}

// ParsePort is a thin helper exposed for tests to validate user input.
func ParsePort(raw string) (int, error) {
	raw = strings.TrimPrefix(strings.TrimSpace(raw), ":")
	n, err := strconv.Atoi(raw)
	if err != nil {
		return 0, err
	}
	if n <= 0 || n > 65535 {
		return 0, fmt.Errorf("port out of range")
	}
	return n, nil
}
