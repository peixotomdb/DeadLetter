package smtp

import (
	"bufio"
	"bytes"
	"log"
	"net"
	"strings"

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

	inData bool
	size   int
	data   bytes.Buffer
}

func newSession(conn net.Conn, logger *log.Logger, saver *storage.Saver) *session {
	return &session{
		conn:   conn,
		reader: bufio.NewReader(conn),
		writer: bufio.NewWriter(conn),
		logger: logger,
		saver:  saver,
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

	if s.saver != nil {
		msg := append([]byte(nil), s.data.Bytes()...)
		meta, err := s.saver.Save(msg)
		if meta != nil {
			s.logger.Printf("[deadletter] stored email at %s", meta.Path)
		}
		if err != nil {
			msg := "failed to index email"
			if meta == nil {
				msg = "failed to store email"
			}
			s.logger.Printf("[deadletter] %s: %v", msg, err)
		} else if meta != nil && meta.JSONPath != "" {
			s.logger.Printf("[deadletter] indexed email at %s", meta.JSONPath)
		}
	}

	s.logger.Printf("[deadletter] received email (%d bytes)", s.size)
	s.size = 0
}
