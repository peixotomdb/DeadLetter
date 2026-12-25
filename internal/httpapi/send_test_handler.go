package httpapi

import (
	"context"
	"fmt"
	"net"
	"net/http"
	"net/smtp"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
)

type sendTestRequest struct {
	Template string   `json:"template"`
	From     string   `json:"from"`
	To       []string `json:"to"`
	Subject  string   `json:"subject"`
	HTML     string   `json:"html"`
	Text     string   `json:"text"`
}

type sendTestResponse struct {
	OK       bool   `json:"ok"`
	Duration int64  `json:"duration_ms"`
	Target   string `json:"target"`
	Error    string `json:"error,omitempty"`
}

// handleSendTestEmail serves POST /emails/send-test: delivers a synthetic email to the local SMTP sink.
func (s *Server) handleSendTestEmail(c *gin.Context) {
	var req sendTestRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, sendTestResponse{Error: "invalid body: " + err.Error()})
		return
	}

	tpl := resolveTemplate(req)
	addr := s.SMTPAddr
	if addr == "" {
		addr = ":1025"
	}
	host, port := splitHostPort(addr)
	dialAddr := net.JoinHostPort(host, port)

	start := time.Now()
	raw := buildMIME(tpl)

	ctx, cancel := context.WithTimeout(c.Request.Context(), 5*time.Second)
	defer cancel()

	if err := dispatch(ctx, dialAddr, host, tpl.From, tpl.To, raw); err != nil {
		c.JSON(http.StatusBadGateway, sendTestResponse{
			OK:       false,
			Duration: time.Since(start).Milliseconds(),
			Target:   dialAddr,
			Error:    err.Error(),
		})
		return
	}

	c.JSON(http.StatusOK, sendTestResponse{
		OK:       true,
		Duration: time.Since(start).Milliseconds(),
		Target:   dialAddr,
	})
}

type testTemplate struct {
	From    string
	To      []string
	Subject string
	HTML    string
	Text    string
}

func resolveTemplate(req sendTestRequest) testTemplate {
	t := builtinTemplate(req.Template)
	if req.From != "" {
		t.From = req.From
	}
	if len(req.To) > 0 {
		t.To = req.To
	}
	if req.Subject != "" {
		t.Subject = req.Subject
	}
	if req.HTML != "" {
		t.HTML = req.HTML
	}
	if req.Text != "" {
		t.Text = req.Text
	}
	if t.From == "" {
		t.From = "noreply@deadletter.local"
	}
	if len(t.To) == 0 {
		t.To = []string{"you@deadletter.local"}
	}
	if t.Subject == "" {
		t.Subject = "Test email from deadLetter"
	}
	return t
}

func builtinTemplate(name string) testTemplate {
	switch name {
	case "welcome":
		return testTemplate{
			From:    "Acme <noreply@acme.test>",
			To:      []string{"you@deadletter.local"},
			Subject: "Welcome to Acme",
			HTML: `<!doctype html><html><body style="font-family:system-ui,sans-serif;max-width:560px;margin:auto;padding:32px;color:#1a1917">
<h1 style="margin:0 0 16px;font-size:22px">Welcome aboard</h1>
<p>Hey there — your account is ready. Click the button below to get started.</p>
<p style="margin:24px 0"><a href="https://acme.test/start" style="background:#111;color:#fff;padding:10px 18px;border-radius:8px;text-decoration:none;font-size:14px">Get started</a></p>
<p style="color:#57534e;font-size:12px">If you didn't sign up, ignore this message.</p>
</body></html>`,
			Text: "Welcome aboard. Visit https://acme.test/start to get started.",
		}
	case "receipt":
		return testTemplate{
			From:    "billing@acme.test",
			To:      []string{"you@deadletter.local"},
			Subject: "Receipt #A-1042 — $28.00",
			HTML: `<!doctype html><html><body style="font-family:system-ui,sans-serif;max-width:560px;margin:auto;padding:32px;color:#1a1917">
<h2 style="margin:0 0 8px">Receipt</h2>
<p style="color:#57534e;margin:0 0 24px">Order #A-1042 · Apr 17, 2026</p>
<table style="width:100%;border-collapse:collapse;font-size:14px">
<tr><td style="padding:8px 0;border-bottom:1px solid #eee">Pro Plan (monthly)</td><td style="text-align:right">$24.00</td></tr>
<tr><td style="padding:8px 0;border-bottom:1px solid #eee">Tax</td><td style="text-align:right">$4.00</td></tr>
<tr><td style="padding:8px 0;font-weight:600">Total</td><td style="text-align:right;font-weight:600">$28.00</td></tr>
</table></body></html>`,
			Text: "Receipt #A-1042 — Total $28.00",
		}
	case "reset":
		return testTemplate{
			From:    "security@acme.test",
			To:      []string{"you@deadletter.local"},
			Subject: "Reset your password",
			HTML: `<!doctype html><html><body style="font-family:system-ui,sans-serif;max-width:560px;margin:auto;padding:32px;color:#1a1917">
<h2 style="margin:0 0 12px">Password reset</h2>
<p>We got a request to reset your password. This link expires in 15 minutes.</p>
<p style="margin:24px 0"><a href="https://acme.test/reset?t=abc123" style="background:#dc2626;color:#fff;padding:10px 18px;border-radius:8px;text-decoration:none;font-size:14px">Reset password</a></p>
<p style="color:#57534e;font-size:12px">If you didn't ask for this, you can safely ignore the email.</p>
</body></html>`,
			Text: "Reset your password: https://acme.test/reset?t=abc123",
		}
	case "alert":
		return testTemplate{
			From:    "alerts@ops.test",
			To:      []string{"oncall@deadletter.local"},
			Subject: "[ALERT] api-gateway p99 latency > 500ms",
			HTML: `<!doctype html><html><body style="font-family:ui-monospace,monospace;max-width:560px;margin:auto;padding:32px;background:#0b0a09;color:#f5f5f4">
<div style="border-left:3px solid #ef4444;padding:12px 16px;background:#141211">
<div style="color:#ef4444;font-size:12px;letter-spacing:.1em">FIRING</div>
<div style="font-size:16px;margin:4px 0 12px">api-gateway p99 &gt; 500ms</div>
<div style="font-size:12px;color:#a3a09a">service=api-gateway region=eu-west-1 severity=warn</div>
</div></body></html>`,
			Text: "FIRING: api-gateway p99 > 500ms",
		}
	case "otp":
		return testTemplate{
			From:    "auth@acme.test",
			To:      []string{"you@deadletter.local"},
			Subject: "Your code: 738214",
			HTML: `<!doctype html><html><body style="font-family:system-ui,sans-serif;max-width:480px;margin:auto;padding:32px;text-align:center;color:#1a1917">
<h2 style="margin:0 0 8px">Your verification code</h2>
<p style="color:#57534e">Enter this code to continue signing in.</p>
<div style="font-family:ui-monospace,monospace;font-size:34px;letter-spacing:.3em;margin:24px 0;font-weight:600">738214</div>
<p style="color:#57534e;font-size:12px">Expires in 10 minutes.</p>
</body></html>`,
			Text: "Your verification code: 738214",
		}
	case "plain":
		return testTemplate{
			From:    "bot@deadletter.local",
			To:      []string{"you@deadletter.local"},
			Subject: "Plain text ping",
			Text:    "Hey — just pinging the inbox from the template gallery. No HTML, just vibes.",
		}
	default:
		return testTemplate{
			From:    "deadletter@local",
			To:      []string{"you@deadletter.local"},
			Subject: "Hello from deadLetter",
			HTML:    `<p>Hi from the <strong>deadLetter</strong> template gallery.</p>`,
			Text:    "Hi from the deadLetter template gallery.",
		}
	}
}

func buildMIME(t testTemplate) []byte {
	boundary := fmt.Sprintf("dl_%d", time.Now().UnixNano())
	var b strings.Builder
	b.WriteString("From: " + t.From + "\r\n")
	b.WriteString("To: " + strings.Join(t.To, ", ") + "\r\n")
	b.WriteString("Subject: " + t.Subject + "\r\n")
	b.WriteString("Date: " + time.Now().UTC().Format(time.RFC1123Z) + "\r\n")
	b.WriteString("MIME-Version: 1.0\r\n")

	hasHTML := t.HTML != ""
	hasText := t.Text != ""

	if hasHTML && hasText {
		b.WriteString("Content-Type: multipart/alternative; boundary=\"" + boundary + "\"\r\n\r\n")
		b.WriteString("--" + boundary + "\r\n")
		b.WriteString("Content-Type: text/plain; charset=UTF-8\r\n\r\n")
		b.WriteString(t.Text + "\r\n")
		b.WriteString("--" + boundary + "\r\n")
		b.WriteString("Content-Type: text/html; charset=UTF-8\r\n\r\n")
		b.WriteString(t.HTML + "\r\n")
		b.WriteString("--" + boundary + "--\r\n")
	} else if hasHTML {
		b.WriteString("Content-Type: text/html; charset=UTF-8\r\n\r\n")
		b.WriteString(t.HTML + "\r\n")
	} else {
		b.WriteString("Content-Type: text/plain; charset=UTF-8\r\n\r\n")
		b.WriteString(t.Text + "\r\n")
	}
	return []byte(b.String())
}

func splitHostPort(addr string) (string, string) {
	host, port, err := net.SplitHostPort(addr)
	if err != nil || host == "" {
		host = "127.0.0.1"
	}
	if port == "" {
		port = "1025"
	}
	return host, port
}

func dispatch(ctx context.Context, addr, helloHost, from string, to []string, raw []byte) error {
	dialer := &net.Dialer{Timeout: 3 * time.Second}
	conn, err := dialer.DialContext(ctx, "tcp", addr)
	if err != nil {
		return fmt.Errorf("dial %s: %w", addr, err)
	}
	defer conn.Close()

	client, err := smtp.NewClient(conn, helloHost)
	if err != nil {
		return fmt.Errorf("smtp client: %w", err)
	}
	defer client.Close()

	if err := client.Hello("deadletter.local"); err != nil {
		return fmt.Errorf("helo: %w", err)
	}
	if err := client.Mail(stripAngles(from)); err != nil {
		return fmt.Errorf("mail from: %w", err)
	}
	for _, rcpt := range to {
		if err := client.Rcpt(stripAngles(rcpt)); err != nil {
			return fmt.Errorf("rcpt: %w", err)
		}
	}
	w, err := client.Data()
	if err != nil {
		return fmt.Errorf("data: %w", err)
	}
	if _, err := w.Write(raw); err != nil {
		return fmt.Errorf("write: %w", err)
	}
	if err := w.Close(); err != nil {
		return fmt.Errorf("close data: %w", err)
	}
	return client.Quit()
}

func stripAngles(addr string) string {
	s := strings.TrimSpace(addr)
	if i := strings.LastIndex(s, "<"); i >= 0 {
		if j := strings.LastIndex(s, ">"); j > i {
			return strings.TrimSpace(s[i+1 : j])
		}
	}
	return s
}
