package smtp

import (
	"bufio"
	"fmt"
	"io"
	"log"
	"net"
	netsmtp "net/smtp"
	"strings"
	"testing"
	"time"

	"github.com/peixotomdb/deadletter/internal/events"
	"github.com/peixotomdb/deadletter/internal/storage"
)

type harness struct {
	addr   string
	saver  *storage.Saver
	index  *storage.Index
	bus    *events.Bus
	events <-chan events.Event
}

// startServer binds an SMTP sink on a free loopback port and tears it down
// with the test.
func startServer(t *testing.T) *harness {
	t.Helper()
	saver := &storage.Saver{Root: t.TempDir()}
	index := storage.BuildIndex(nil)
	bus := events.NewBus()
	ch, unsubscribe := bus.Subscribe()

	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatalf("listen: %v", err)
	}
	srv := NewServer(ln.Addr().String(), log.New(io.Discard, "", 0), saver, index, bus)

	done := make(chan error, 1)
	go func() { done <- srv.Serve(ln) }()

	t.Cleanup(func() {
		ln.Close()
		select {
		case err := <-done:
			if err != nil {
				t.Errorf("Serve returned %v", err)
			}
		case <-time.After(2 * time.Second):
			t.Errorf("Serve did not return after the listener was closed")
		}
		unsubscribe()
		bus.Close()
	})

	return &harness{addr: ln.Addr().String(), saver: saver, index: index, bus: bus, events: ch}
}

func (h *harness) waitForEmail(t *testing.T) events.Event {
	t.Helper()
	select {
	case evt := <-h.events:
		return evt
	case <-time.After(3 * time.Second):
		t.Fatalf("timed out waiting for email.received event")
	}
	return events.Event{}
}

func TestNewServerDefaults(t *testing.T) {
	srv := NewServer("", nil, nil, nil, nil)
	if srv.Addr != ":1025" {
		t.Errorf("default addr = %q", srv.Addr)
	}
	if srv.Logger == nil {
		t.Errorf("logger should default to log.Default()")
	}
}

func TestServerStoresMessageSentWithNetSMTP(t *testing.T) {
	h := startServer(t)

	msg := strings.Join([]string{
		"From: Alice <alice@example.test>",
		"To: bob@example.test",
		"Subject: Integration hello",
		"Content-Type: text/plain; charset=utf-8",
		"",
		"Hello from net/smtp.",
	}, "\r\n") + "\r\n"

	if err := netsmtp.SendMail(h.addr, nil, "envelope@example.test", []string{"bob@example.test"}, []byte(msg)); err != nil {
		t.Fatalf("SendMail: %v", err)
	}

	evt := h.waitForEmail(t)
	if evt.Type != "email.received" {
		t.Fatalf("event type = %s", evt.Type)
	}
	id, _ := evt.Payload["id"].(string)
	if id == "" {
		t.Fatalf("event payload has no id: %v", evt.Payload)
	}
	if evt.Payload["subject"] != "Integration hello" {
		t.Errorf("event subject = %v", evt.Payload["subject"])
	}

	email, ok := h.index.Get(id)
	if !ok {
		t.Fatalf("email %s not in index", id)
	}
	if email.Immutable.Envelope.From != "Alice <alice@example.test>" {
		t.Errorf("from = %q", email.Immutable.Envelope.From)
	}
	if to := email.Immutable.Envelope.To; len(to) != 1 || to[0] != "bob@example.test" {
		t.Errorf("to = %v", to)
	}
	if email.Immutable.Headers["subject"] != "Integration hello" {
		t.Errorf("subject = %q", email.Immutable.Headers["subject"])
	}
	if len(email.Parsed.Bodies) != 1 || !strings.Contains(email.Parsed.Bodies[0].Content, "Hello from net/smtp.") {
		t.Errorf("parsed bodies = %+v", email.Parsed.Bodies)
	}

	onDisk, err := h.saver.Load(id)
	if err != nil {
		t.Fatalf("Load from disk: %v", err)
	}
	if onDisk.Immutable.SizeBytes == 0 {
		t.Errorf("stored size is zero")
	}
	if h.index.MetricsSnapshot().TotalEmails != 1 {
		t.Errorf("index metrics = %+v", h.index.MetricsSnapshot())
	}
}

func TestServerHandlesMultipleMessagesOnOneConnection(t *testing.T) {
	h := startServer(t)

	client, err := netsmtp.Dial(h.addr)
	if err != nil {
		t.Fatalf("Dial: %v", err)
	}
	defer client.Close()

	for i := 0; i < 2; i++ {
		if err := client.Mail("a@b.test"); err != nil {
			t.Fatalf("MAIL %d: %v", i, err)
		}
		if err := client.Rcpt("c@d.test"); err != nil {
			t.Fatalf("RCPT %d: %v", i, err)
		}
		w, err := client.Data()
		if err != nil {
			t.Fatalf("DATA %d: %v", i, err)
		}
		fmt.Fprintf(w, "From: a@b.test\r\nTo: c@d.test\r\nSubject: msg %d\r\n\r\nbody %d\r\n", i, i)
		if err := w.Close(); err != nil {
			t.Fatalf("close data %d: %v", i, err)
		}
		time.Sleep(2 * time.Millisecond)
	}
	if err := client.Quit(); err != nil {
		t.Fatalf("QUIT: %v", err)
	}

	subjects := map[string]bool{}
	for i := 0; i < 2; i++ {
		evt := h.waitForEmail(t)
		subjects[fmt.Sprint(evt.Payload["subject"])] = true
	}
	if !subjects["msg 0"] || !subjects["msg 1"] {
		t.Errorf("subjects = %v", subjects)
	}
	if got := h.index.MetricsSnapshot().TotalEmails; got != 2 {
		t.Errorf("TotalEmails = %d", got)
	}
	// Same sender and subject prefix differ, so nothing should be flagged.
	for _, email := range h.index.List() {
		if h.index.DerivedInfoFor(email.Immutable.ID).Repeated {
			t.Errorf("unexpected repeated flag on %s", email.Immutable.ID)
		}
	}
}

func TestServerRawProtocolResponses(t *testing.T) {
	h := startServer(t)

	conn, err := net.Dial("tcp", h.addr)
	if err != nil {
		t.Fatalf("dial: %v", err)
	}
	defer conn.Close()
	conn.SetDeadline(time.Now().Add(3 * time.Second))
	reader := bufio.NewReader(conn)

	expect := func(prefix string) {
		t.Helper()
		line, err := reader.ReadString('\n')
		if err != nil {
			t.Fatalf("read: %v", err)
		}
		if !strings.HasPrefix(line, prefix) {
			t.Fatalf("got %q, want prefix %q", line, prefix)
		}
	}
	send := func(line string) {
		t.Helper()
		if _, err := io.WriteString(conn, line+"\r\n"); err != nil {
			t.Fatalf("write: %v", err)
		}
	}

	expect("220 ")
	send("EHLO client.test")
	expect("250 ")
	send("NOOP")
	expect("250 ")
	send("MAIL FROM:<x@y.test>")
	expect("250 ")
	send("RCPT TO:<z@w.test>")
	expect("250 ")
	send("DATA")
	expect("354 ")
	send("From: x@y.test")
	send("To: z@w.test")
	send("Subject: raw")
	send("")
	send("line one")
	send("..dot stuffed line")
	send(".")
	expect("250 ")
	send("QUIT")
	expect("221 ")

	evt := h.waitForEmail(t)
	id := evt.Payload["id"].(string)
	email, ok := h.index.Get(id)
	if !ok {
		t.Fatalf("email not indexed")
	}
	if email.Immutable.Envelope.From != "x@y.test" || email.Immutable.Headers["subject"] != "raw" {
		t.Errorf("email = %+v", email.Immutable)
	}
}

func TestServerWithoutSaverStillAcceptsMail(t *testing.T) {
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatalf("listen: %v", err)
	}
	srv := NewServer("", log.New(io.Discard, "", 0), nil, nil, nil)
	go srv.Serve(ln)
	defer ln.Close()

	err = netsmtp.SendMail(ln.Addr().String(), nil, "a@b.test", []string{"c@d.test"}, []byte("Subject: x\r\n\r\nbody\r\n"))
	if err != nil {
		t.Fatalf("SendMail: %v", err)
	}
}
