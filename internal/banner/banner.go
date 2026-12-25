// Package banner renders the colorized boot output used by `deadletter up`.
//
// The format is:
//
//	[15:04:05] ● smtp    listening on :1025
//
// Writes go to the provided io.Writer. Colors disabled when NO_COLOR is set or
// stdout is not a terminal.
package banner

import (
	"fmt"
	"io"
	"os"
	"strings"
	"time"
)

const (
	colorReset   = "\x1b[0m"
	colorGrey    = "\x1b[90m"
	colorBold    = "\x1b[1m"
	colorGreen   = "\x1b[32m"
	colorYellow  = "\x1b[33m"
	colorRed     = "\x1b[31m"
	colorCyan    = "\x1b[36m"
	colorMagenta = "\x1b[35m"
)

// Level controls the bullet color.
type Level int

const (
	LevelOK Level = iota
	LevelWarn
	LevelErr
	LevelInfo
)

// Printer emits status lines.
type Printer struct {
	w      io.Writer
	color  bool
	labelW int
}

// New builds a Printer that writes to w. Colors auto-detect from NO_COLOR/TERM.
func New(w io.Writer) *Printer {
	return &Printer{w: w, color: colorEnabled(), labelW: 8}
}

func colorEnabled() bool {
	if os.Getenv("NO_COLOR") != "" {
		return false
	}
	if os.Getenv("TERM") == "dumb" {
		return false
	}
	fi, err := os.Stdout.Stat()
	if err != nil {
		return false
	}
	return (fi.Mode() & os.ModeCharDevice) != 0
}

// Header prints the brand line. Example: "deadletter v1.2.0 · Where Messages Go to Rest".
func (p *Printer) Header(version, tagline string) {
	if p.color {
		fmt.Fprintf(p.w, "%s📮 deadletter%s %s%s%s %s· %s%s\n",
			colorBold, colorReset,
			colorCyan, version, colorReset,
			colorGrey, tagline, colorReset)
		return
	}
	fmt.Fprintf(p.w, "deadletter %s · %s\n", version, tagline)
}

// Line prints a single bullet line.
func (p *Printer) Line(level Level, label, msg string) {
	ts := time.Now().Format("15:04:05")
	bullet := p.bullet(level)
	lbl := p.pad(label, p.labelW)
	if p.color {
		fmt.Fprintf(p.w, "%s[%s]%s %s %s%s%s %s\n",
			colorGrey, ts, colorReset,
			bullet,
			colorBold, lbl, colorReset,
			msg)
		return
	}
	fmt.Fprintf(p.w, "[%s] %s %s %s\n", ts, p.asciiBullet(level), lbl, msg)
}

// OK is shorthand for Line(LevelOK, ...).
func (p *Printer) OK(label, msg string) { p.Line(LevelOK, label, msg) }

// Warn is shorthand for Line(LevelWarn, ...).
func (p *Printer) Warn(label, msg string) { p.Line(LevelWarn, label, msg) }

// Err is shorthand for Line(LevelErr, ...).
func (p *Printer) Err(label, msg string) { p.Line(LevelErr, label, msg) }

// Info is shorthand for Line(LevelInfo, ...).
func (p *Printer) Info(label, msg string) { p.Line(LevelInfo, label, msg) }

// Footer prints a single blank-line break plus a friendly pointer.
func (p *Printer) Footer(uiURL string) {
	if uiURL == "" {
		fmt.Fprintln(p.w)
		return
	}
	if p.color {
		fmt.Fprintf(p.w, "\n%s→%s open %s%s%s\n",
			colorMagenta, colorReset,
			colorCyan, uiURL, colorReset)
		return
	}
	fmt.Fprintf(p.w, "\n-> open %s\n", uiURL)
}

func (p *Printer) bullet(l Level) string {
	if !p.color {
		return p.asciiBullet(l)
	}
	switch l {
	case LevelWarn:
		return colorYellow + "●" + colorReset
	case LevelErr:
		return colorRed + "●" + colorReset
	case LevelInfo:
		return colorCyan + "●" + colorReset
	default:
		return colorGreen + "●" + colorReset
	}
}

func (p *Printer) asciiBullet(l Level) string {
	switch l {
	case LevelWarn:
		return "!"
	case LevelErr:
		return "x"
	case LevelInfo:
		return "*"
	default:
		return "o"
	}
}

func (p *Printer) pad(s string, n int) string {
	if len(s) >= n {
		return s
	}
	return s + strings.Repeat(" ", n-len(s))
}
