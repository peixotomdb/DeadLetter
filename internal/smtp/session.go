package smtp

import (
	"bufio"
	"bytes"
	"log"
	"net"
	"strings"
	"time"

	"github.com/peixotomdb/deadletter/internal/events"
	"github.com/peixotomdb/deadletter/internal/storage"
)

const banner = "220 deadletter SMTP ready\r\n"

// session encapsulates the SMTP command interpreter for a single client.
type session struct {
	conn   net.Conn
	reader *bufio.Reader
	writer *bufio.Writer
	logger *log.Logger
	saver  *storage.Saver
	index  *storage.Index
	events *events.Bus

	inData bool
	size   int
	data   bytes.Buffer
}

func newSession(conn net.Conn, logger *log.Logger, saver *storage.Saver, index *storage.Index, bus *events.Bus) *session {
	return &session{
		conn:   conn,
		reader: bufio.NewReader(conn),
		writer: bufio.NewWriter(conn),
		logger: logger,
		saver:  saver,
		index:  index,
		events: bus,
	}
}

func (s *session) handle() {
	defer s.conn.Close()

	s.write(banner)

	for {
		rawLine, err := s.reader.ReadString('\n')
		if err != nil {
			return
		}

		line := strings.TrimRight(rawLine, "\r\n")

		if s.inData {
			if line == "." {
				s.finishData()
				continue
			}

			s.appendData(rawLine)
			continue
		}

		if s.handleCommand(line) {
			return
		}
	}
}

func (s *session) write(msg string) {
	_, _ = s.writer.WriteString(msg)
	_ = s.writer.Flush()
}

func (s *session) handleCommand(line string) bool {
	upper := strings.ToUpper(line)

	switch {
	case strings.HasPrefix(upper, "HELO"),
		strings.HasPrefix(upper, "EHLO"):
		s.write("250 OK\r\n")

	case strings.HasPrefix(upper, "MAIL FROM"):
		s.write("250 OK\r\n")

	case strings.HasPrefix(upper, "RCPT TO"):
		s.write("250 OK\r\n")

	case upper == "DATA":
		s.inData = true
		s.data.Reset()
		s.size = 0
		s.write("354 End data with <CR><LF>.<CR><LF>\r\n")

	case upper == "QUIT":
		s.write("221 Bye\r\n")
		return true

	default:
		s.write("250 OK\r\n")
	}

	return false
}

func (s *session) appendData(rawLine string) {
	s.size += len(rawLine)
	s.data.WriteString(rawLine)
}

func (s *session) finishData() {
	s.inData = false
	s.write("250 Message accepted\r\n")

	var email *storage.Email
	if s.saver != nil {
		msg := append([]byte(nil), s.data.Bytes()...)
		var err error
		email, err = s.saver.Save(msg)
		if err != nil {
			s.logger.Printf("[deadletter] failed to persist email: %v", err)
		} else if email != nil && s.index != nil {
			s.index.Add(email)
		}
	}

	if email == nil {
		s.logger.Printf("[deadletter] received email (%d bytes)", s.size)
	} else {
		from := strings.TrimSpace(email.Immutable.Envelope.From)
		if from == "" {
			from = "unknown"
		}
		subject := email.Immutable.Headers["subject"]
		if subject == "" {
			subject = "(no subject)"
		}
		s.logger.Printf("[deadletter] email %s from %s subject %q (%d bytes)",
			email.Immutable.ID,
			from,
			subject,
			email.Immutable.SizeBytes)
	}

	if s.events != nil && email != nil {
		derived := storage.DerivedInfo{}
		if s.index != nil {
			derived = s.index.DerivedInfoFor(email.Immutable.ID)
		}
		payload := map[string]interface{}{
			"id":       email.Immutable.ID,
			"from":     email.Immutable.Envelope.From,
			"subject":  email.Immutable.Headers["subject"],
			"repeated": derived.Repeated,
		}
		s.events.Publish(events.Event{Type: "email.received", Timestamp: time.Now().UTC(), Payload: payload})
	}

	s.size = 0
}
