package storage

import (
	"encoding/base64"
	"strings"
	"testing"
)

// crlf joins lines with CRLF line endings as an SMTP client would send them.
func crlf(lines ...string) []byte {
	return []byte(strings.Join(lines, "\r\n") + "\r\n")
}

func TestParseMIMEEmailPlainText(t *testing.T) {
	raw := crlf(
		"From: alice@example.test",
		"To: bob@example.test, carol@example.test",
		"Subject: Hello",
		"Content-Type: text/plain; charset=utf-8",
		"",
		"Just a plain body.",
	)

	parsed, err := parseMIMEEmail(raw)
	if err != nil {
		t.Fatalf("parseMIMEEmail: %v", err)
	}
	if got := parsed.Headers["subject"]; len(got) != 1 || got[0] != "Hello" {
		t.Fatalf("subject = %v, want [Hello]", got)
	}
	if len(parsed.Bodies) != 1 {
		t.Fatalf("bodies = %d, want 1", len(parsed.Bodies))
	}
	body := parsed.Bodies[0]
	if body.ContentType != "text/plain" {
		t.Errorf("content type = %q, want text/plain", body.ContentType)
	}
	if body.Charset != "utf-8" {
		t.Errorf("charset = %q, want utf-8", body.Charset)
	}
	if strings.TrimSpace(body.Content) != "Just a plain body." {
		t.Errorf("content = %q", body.Content)
	}
	if body.Sanitized {
		t.Errorf("plain text body must not be marked sanitized")
	}
}

func TestParseMIMEEmailMultipartAlternative(t *testing.T) {
	raw := crlf(
		"From: alice@example.test",
		"To: bob@example.test",
		"Subject: Multi",
		"MIME-Version: 1.0",
		`Content-Type: multipart/alternative; boundary="XYZ"`,
		"",
		"--XYZ",
		"Content-Type: text/plain; charset=utf-8",
		"",
		"text part",
		"--XYZ",
		"Content-Type: text/html; charset=utf-8",
		"",
		"<html><body><p>html part</p></body></html>",
		"--XYZ--",
	)

	parsed, err := parseMIMEEmail(raw)
	if err != nil {
		t.Fatalf("parseMIMEEmail: %v", err)
	}
	if len(parsed.Bodies) != 2 {
		t.Fatalf("bodies = %d, want 2", len(parsed.Bodies))
	}
	if parsed.Bodies[0].ContentType != "text/plain" || !strings.Contains(parsed.Bodies[0].Content, "text part") {
		t.Errorf("first body = %+v", parsed.Bodies[0])
	}
	html := parsed.Bodies[1]
	if html.ContentType != "text/html" || !html.Sanitized {
		t.Errorf("second body = %+v", html)
	}
	if !strings.Contains(html.Content, "<p>html part</p>") {
		t.Errorf("html content lost: %q", html.Content)
	}
	if len(parsed.Errors) != 0 {
		t.Errorf("unexpected errors: %v", parsed.Errors)
	}
}

func TestParseMIMEEmailMultipartMissingBoundary(t *testing.T) {
	raw := crlf(
		"From: a@b.test",
		"To: c@d.test",
		"Subject: Broken",
		"Content-Type: multipart/mixed",
		"",
		"body",
	)
	parsed, err := parseMIMEEmail(raw)
	if err != nil {
		t.Fatalf("parseMIMEEmail should not fail on bad multipart: %v", err)
	}
	if len(parsed.Errors) == 0 || !strings.Contains(parsed.Errors[0], "boundary") {
		t.Fatalf("expected a boundary error, got %v", parsed.Errors)
	}
}

func TestParseMIMEEmailCharsetDecoding(t *testing.T) {
	// "café" in ISO-8859-1 is 63 61 66 E9.
	latin1 := []byte{'c', 'a', 'f', 0xE9}

	cases := []struct {
		name     string
		encoding string
		payload  string
	}{
		{name: "base64", encoding: "base64", payload: base64.StdEncoding.EncodeToString(latin1)},
		{name: "quoted-printable", encoding: "quoted-printable", payload: "caf=E9"},
		{name: "8bit", encoding: "8bit", payload: string(latin1)},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			raw := crlf(
				"From: a@b.test",
				"To: c@d.test",
				"Subject: Charset",
				"Content-Type: text/plain; charset=iso-8859-1",
				"Content-Transfer-Encoding: "+tc.encoding,
				"",
				tc.payload,
			)
			parsed, err := parseMIMEEmail(raw)
			if err != nil {
				t.Fatalf("parseMIMEEmail: %v", err)
			}
			if len(parsed.Bodies) != 1 {
				t.Fatalf("bodies = %d, want 1", len(parsed.Bodies))
			}
			body := parsed.Bodies[0]
			if body.Error != "" {
				t.Fatalf("unexpected body error: %s", body.Error)
			}
			if !strings.HasPrefix(body.Content, "caf\u00e9") {
				t.Errorf("content = %q, want it to start with caf\u00e9", body.Content)
			}
		})
	}
}

func TestParseMIMEEmailUnsupportedTransferEncoding(t *testing.T) {
	raw := crlf(
		"From: a@b.test",
		"To: c@d.test",
		"Content-Type: text/plain",
		"Content-Transfer-Encoding: x-uuencode",
		"",
		"whatever",
	)
	parsed, err := parseMIMEEmail(raw)
	if err != nil {
		t.Fatalf("parseMIMEEmail: %v", err)
	}
	if len(parsed.Bodies) != 1 || parsed.Bodies[0].Error == "" {
		t.Fatalf("expected a body error, got %+v", parsed.Bodies)
	}
}

func TestParseMIMEEmailDecodesEncodedWordHeaders(t *testing.T) {
	subject := base64.StdEncoding.EncodeToString([]byte("Ol\u00e1 mundo"))
	raw := crlf(
		"From: =?UTF-8?Q?Jo=C3=A3o?= <joao@example.test>",
		"To: c@d.test",
		"Subject: =?UTF-8?B?"+subject+"?=",
		"",
		"body",
	)
	parsed, err := parseMIMEEmail(raw)
	if err != nil {
		t.Fatalf("parseMIMEEmail: %v", err)
	}
	if got := parsed.Headers["subject"]; len(got) != 1 || got[0] != "Ol\u00e1 mundo" {
		t.Errorf("subject = %v", got)
	}
	if got := parsed.Headers["from"]; len(got) != 1 || !strings.HasPrefix(got[0], "Jo\u00e3o") {
		t.Errorf("from = %v", got)
	}
}

func TestParseMIMEEmailAttachmentIsNotInlined(t *testing.T) {
	raw := crlf(
		"From: a@b.test",
		"To: c@d.test",
		`Content-Type: multipart/mixed; boundary="B"`,
		"",
		"--B",
		"Content-Type: text/plain",
		"",
		"hello",
		"--B",
		`Content-Type: application/pdf; name="x.pdf"`,
		"Content-Transfer-Encoding: base64",
		"",
		base64.StdEncoding.EncodeToString([]byte("%PDF-1.4")),
		"--B--",
	)
	parsed, err := parseMIMEEmail(raw)
	if err != nil {
		t.Fatalf("parseMIMEEmail: %v", err)
	}
	if len(parsed.Bodies) != 2 {
		t.Fatalf("bodies = %d, want 2", len(parsed.Bodies))
	}
	pdf := parsed.Bodies[1]
	if pdf.ContentType != "application/pdf" || pdf.Content != "" || pdf.Error != "unsupported content type" {
		t.Errorf("attachment body = %+v", pdf)
	}
	if pdf.SizeBytes != len("%PDF-1.4") {
		t.Errorf("attachment size = %d", pdf.SizeBytes)
	}
}

func TestParseMIMEEmailInvalidMessage(t *testing.T) {
	// No header block at all: net/mail cannot find the header/body split.
	if _, err := parseMIMEEmail([]byte("")); err == nil {
		t.Fatalf("expected an error for an empty message")
	}
}

func TestSanitizeHTML(t *testing.T) {
	cases := []struct {
		name        string
		in          string
		wantPresent []string
		wantAbsent  []string
	}{
		{
			name:       "script tag removed",
			in:         `<html><body><p>hi</p><script>alert(1)</script></body></html>`,
			wantAbsent: []string{"<script", "alert(1)"},
			wantPresent: []string{
				"<p>hi</p>",
			},
		},
		{
			name:        "javascript href dropped",
			in:          `<a href="javascript:alert(1)">x</a><a href="https://example.test/ok">y</a>`,
			wantAbsent:  []string{"javascript:"},
			wantPresent: []string{`href="https://example.test/ok"`},
		},
		{
			name:        "javascript href with uppercase scheme dropped",
			in:          `<a href="JaVaScRiPt:alert(1)">x</a>`,
			wantAbsent:  []string{"alert(1)", "href"},
			wantPresent: []string{"<a>x</a>"},
		},
		{
			name:        "event handlers stripped",
			in:          `<img src="https://example.test/a.png" onerror="alert(1)" onload="x()">`,
			wantAbsent:  []string{"onerror", "onload"},
			wantPresent: []string{`src="https://example.test/a.png"`},
		},
		{
			name:       "iframe object embed removed",
			in:         `<iframe src="https://evil.test"></iframe><object data="x"></object><embed src="y"><p>keep</p>`,
			wantAbsent: []string{"<iframe", "<object", "<embed"},
			wantPresent: []string{
				"<p>keep</p>",
			},
		},
		{
			name:        "data image src kept but data text dropped",
			in:          `<img src="data:image/png;base64,AAAA"><img src="data:text/html;base64,PHNjcmlwdD4=">`,
			wantPresent: []string{`src="data:image/png;base64,AAAA"`},
			wantAbsent:  []string{"data:text/html"},
		},
		{
			name:        "relative and mailto hrefs kept",
			in:          `<a href="/path">a</a><a href="mailto:x@y.test">c</a>`,
			wantPresent: []string{`href="/path"`, `href="mailto:x@y.test"`},
		},
		{
			name:        "inline style with expression dropped",
			in:          `<p style="color:red">ok</p><p style="width:expression(alert(1))">bad</p>`,
			wantPresent: []string{`style="color:red"`},
			wantAbsent:  []string{"expression"},
		},
		{
			name:        "style tag with import removed",
			in:          `<style>@import url(https://evil.test/x.css)</style><style>p{color:blue}</style>`,
			wantPresent: []string{"p{color:blue}"},
			wantAbsent:  []string{"@import"},
		},
		{
			name:        "doctype added when missing",
			in:          `<p>x</p>`,
			wantPresent: []string{"<!doctype html>"},
		},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			out := sanitizeHTML(tc.in)
			lower := strings.ToLower(out)
			for _, want := range tc.wantPresent {
				if !strings.Contains(out, want) {
					t.Errorf("output missing %q:\n%s", want, out)
				}
			}
			for _, bad := range tc.wantAbsent {
				if strings.Contains(lower, strings.ToLower(bad)) {
					t.Errorf("output still contains %q:\n%s", bad, out)
				}
			}
		})
	}
}

func TestIsSafeURL(t *testing.T) {
	cases := map[string]bool{
		"https://example.test":     true,
		"http://example.test":      true,
		"mailto:a@b.test":          true,
		"/relative":                true,
		"javascript:alert(1)":      false,
		"JAVASCRIPT:alert(1)":      false,
		"vbscript:x":               false,
		"data:text/html,<script>":  false,
		"relative-without-slash":   false,
		"  https://padded.test  ":  true,
		"ftp://files.example.test": false,
	}
	for in, want := range cases {
		if got := isSafeURL(in); got != want {
			t.Errorf("isSafeURL(%q) = %v, want %v", in, got, want)
		}
	}
}

func TestParseContentType(t *testing.T) {
	cases := []struct {
		in        string
		wantMedia string
		wantParam string
	}{
		{"", "text/plain", ""},
		{"TEXT/HTML; charset=UTF-8", "text/html", "UTF-8"},
		{`text/plain; charset="iso-8859-1"`, "text/plain", "iso-8859-1"},
		{"garbage;;;", "garbage;;;", ""},
	}
	for _, tc := range cases {
		media, params := parseContentType(tc.in)
		if media != tc.wantMedia {
			t.Errorf("parseContentType(%q) media = %q, want %q", tc.in, media, tc.wantMedia)
		}
		if params["charset"] != tc.wantParam {
			t.Errorf("parseContentType(%q) charset = %q, want %q", tc.in, params["charset"], tc.wantParam)
		}
	}
}
