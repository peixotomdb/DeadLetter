package storage

import (
	"bytes"
	"encoding/base64"
	"errors"
	"fmt"
	htmlstd "html"
	"io"
	"mime"
	"mime/multipart"
	"mime/quotedprintable"
	"net/mail"
	"net/textproto"
	"net/url"
	"strings"

	xhtml "golang.org/x/net/html"
	htmlcharset "golang.org/x/net/html/charset"
)

func parseMIMEEmail(raw []byte) (ParsedEmail, error) {
	var result ParsedEmail
	msg, err := mail.ReadMessage(bytes.NewReader(raw))
	if err != nil {
		return result, err
	}

	result.Headers = decodeAllHeaders(textproto.MIMEHeader(msg.Header))

	body, err := io.ReadAll(msg.Body)
	if err != nil {
		return result, err
	}

	bodies, parseErr := parseMIMESection(textproto.MIMEHeader(msg.Header), body)
	result.Bodies = bodies
	if parseErr != nil {
		result.Errors = append(result.Errors, parseErr.Error())
	}

	return result, nil
}

func decodeAllHeaders(header textproto.MIMEHeader) map[string][]string {
	out := make(map[string][]string, len(header))
	decoder := mime.WordDecoder{
		CharsetReader: func(charset string, input io.Reader) (io.Reader, error) {
			return htmlcharset.NewReaderLabel(charset, input)
		},
	}

	for key, values := range header {
		lowered := strings.ToLower(key)
		for _, value := range values {
			decoded, err := decoder.DecodeHeader(value)
			if err != nil {
				out[lowered] = append(out[lowered], value)
				continue
			}
			out[lowered] = append(out[lowered], decoded)
		}
	}
	return out
}

func parseMIMESection(header textproto.MIMEHeader, body []byte) ([]EmailBody, error) {
	mediaType, params := parseContentType(header.Get("Content-Type"))
	if strings.HasPrefix(mediaType, "multipart/") {
		boundary := params["boundary"]
		if boundary == "" {
			return nil, fmt.Errorf("multipart message missing boundary")
		}
		reader := multipart.NewReader(bytes.NewReader(body), boundary)
		var result []EmailBody
		var parseErr error
		for {
			part, err := reader.NextPart()
			if errors.Is(err, io.EOF) {
				break
			}
			if err != nil {
				return result, err
			}
			partBody, err := io.ReadAll(part)
			if err != nil {
				return result, err
			}
			sub, err := parseMIMESection(part.Header, partBody)
			result = append(result, sub...)
			if err != nil {
				parseErr = err
			}
		}
		return result, parseErr
	}

	encoding := header.Get("Content-Transfer-Encoding")
	decoded, err := decodeTransferEncoding(body, encoding)
	bodyInfo := EmailBody{
		ContentType: mediaType,
		Charset:     strings.ToLower(params["charset"]),
		SizeBytes:   len(decoded),
	}
	if err != nil {
		bodyInfo.Error = err.Error()
		return []EmailBody{bodyInfo}, nil
	}

	content, err := convertToUTF8(decoded, bodyInfo.Charset)
	if err != nil {
		bodyInfo.Error = err.Error()
		bodyInfo.Content = string(decoded)
		return []EmailBody{bodyInfo}, nil
	}

	if strings.Contains(mediaType, "html") {
		bodyInfo.Content = sanitizeHTML(content)
		bodyInfo.Sanitized = true
	} else if strings.Contains(mediaType, "text") {
		bodyInfo.Content = content
	} else {
		bodyInfo.Content = ""
		bodyInfo.Error = "unsupported content type"
	}

	return []EmailBody{bodyInfo}, nil
}

func parseContentType(raw string) (string, map[string]string) {
	if raw == "" {
		return "text/plain", map[string]string{}
	}
	mediaType, params, err := mime.ParseMediaType(raw)
	if err != nil {
		return strings.ToLower(raw), map[string]string{}
	}
	return strings.ToLower(mediaType), params
}

func decodeTransferEncoding(body []byte, encoding string) ([]byte, error) {
	switch strings.ToLower(strings.TrimSpace(encoding)) {
	case "", "7bit", "8bit", "binary":
		return body, nil
	case "base64":
		decoded := make([]byte, base64.StdEncoding.DecodedLen(len(body)))
		n, err := base64.StdEncoding.Decode(decoded, body)
		if err != nil {
			return nil, err
		}
		return decoded[:n], nil
	case "quoted-printable":
		reader := quotedprintable.NewReader(bytes.NewReader(body))
		return io.ReadAll(reader)
	default:
		return nil, fmt.Errorf("unsupported transfer encoding %q", encoding)
	}
}

func convertToUTF8(data []byte, charset string) (string, error) {
	if charset == "" || strings.EqualFold(charset, "utf-8") {
		return string(data), nil
	}
	reader, err := htmlcharset.NewReaderLabel(charset, bytes.NewReader(data))
	if err != nil {
		return "", err
	}
	converted, err := io.ReadAll(reader)
	if err != nil {
		return "", err
	}
	return string(converted), nil
}

func sanitizeHTML(raw string) string {
	doc, err := xhtml.Parse(strings.NewReader(raw))
	if err != nil {
		return wrapPlainTextHTML(raw)
	}
	sanitizeNode(doc)

	var builder strings.Builder
	if !hasDoctypeNode(doc) {
		builder.WriteString("<!doctype html>\n")
	}
	renderNodeChildren(&builder, doc)
	return builder.String()
}

var disallowedTags = map[string]bool{
	"script": true,
	"iframe": true,
	"object": true,
	"embed":  true,
}

func sanitizeNode(n *xhtml.Node) {
	if n == nil {
		return
	}
	for child := n.FirstChild; child != nil; {
		next := child.NextSibling
		if child.Type == xhtml.ElementNode && disallowedTags[strings.ToLower(child.Data)] {
			n.RemoveChild(child)
			child = next
			continue
		}
		if child.Type == xhtml.ElementNode && strings.EqualFold(child.Data, "style") {
			if !sanitizeStyleTag(child) {
				n.RemoveChild(child)
				child = next
				continue
			}
		}
		if child.Type == xhtml.ElementNode {
			child.Attr = sanitizeAttributes(child.Attr)
		}
		sanitizeNode(child)
		child = next
	}
}

func sanitizeAttributes(attrs []xhtml.Attribute) []xhtml.Attribute {
	var cleaned []xhtml.Attribute
	for _, attr := range attrs {
		key := strings.ToLower(attr.Key)
		switch {
		case strings.HasPrefix(key, "on"):
			continue
		case key == "style":
			if safe := sanitizeInlineStyle(attr.Val); safe != "" {
				attr.Val = safe
				cleaned = append(cleaned, attr)
			}
		case key == "class" || key == "id":
			cleaned = append(cleaned, attr)
		case key == "href" && !isSafeURL(attr.Val):
			continue
		case key == "src" && !isSafeSrc(attr.Val):
			continue
		default:
			cleaned = append(cleaned, attr)
		}
	}
	return cleaned
}

func findBodyNode(n *xhtml.Node) *xhtml.Node {
	if n == nil {
		return nil
	}
	if n.Type == xhtml.ElementNode && strings.EqualFold(n.Data, "body") {
		return n
	}
	for c := n.FirstChild; c != nil; c = c.NextSibling {
		if found := findBodyNode(c); found != nil {
			return found
		}
	}
	return nil
}

func findNode(n *xhtml.Node, name string) *xhtml.Node {
	if n == nil {
		return nil
	}
	if n.Type == xhtml.ElementNode && strings.EqualFold(n.Data, name) {
		return n
	}
	for c := n.FirstChild; c != nil; c = c.NextSibling {
		if found := findNode(c, name); found != nil {
			return found
		}
	}
	return nil
}

func isSafeURL(value string) bool {
	parsed, err := url.Parse(strings.TrimSpace(value))
	if err != nil {
		return false
	}
	if parsed.Scheme == "" {
		return strings.HasPrefix(parsed.Path, "/") || strings.HasPrefix(parsed.Path, "#")
	}
	switch strings.ToLower(parsed.Scheme) {
	case "http", "https", "mailto":
		return true
	default:
		return false
	}
}

func isSafeSrc(value string) bool {
	trimmed := strings.TrimSpace(value)
	if trimmed == "" {
		return false
	}
	if strings.HasPrefix(strings.ToLower(trimmed), "data:image/") {
		return true
	}
	return isSafeURL(trimmed)
}

func sanitizeInlineStyle(value string) string {
	badTokens := []string{"expression", "javascript:", "behaviour", "behavior"}
	lowered := strings.ToLower(value)
	for _, token := range badTokens {
		if strings.Contains(lowered, token) {
			return ""
		}
	}
	return value
}

func sanitizeStyleTag(node *xhtml.Node) bool {
	var buffer strings.Builder
	for c := node.FirstChild; c != nil; c = c.NextSibling {
		if c.Type == xhtml.TextNode {
			buffer.WriteString(c.Data)
		}
	}
	css := buffer.String()
	if css == "" {
		return false
	}
	if containsDangerousCSS(css) {
		return false
	}
	node.FirstChild = &xhtml.Node{Type: xhtml.TextNode, Data: css}
	node.LastChild = node.FirstChild
	return true
}

func containsDangerousCSS(css string) bool {
	lower := strings.ToLower(css)
	if strings.Contains(lower, "@import") || strings.Contains(lower, "expression") || strings.Contains(lower, "javascript:") {
		return true
	}
	return false
}

func hasDoctypeNode(n *xhtml.Node) bool {
	for child := n.FirstChild; child != nil; child = child.NextSibling {
		if child.Type == xhtml.DoctypeNode {
			return true
		}
	}
	return false
}

func renderNodeChildren(builder *strings.Builder, parent *xhtml.Node) {
	if parent == nil {
		return
	}
	for child := parent.FirstChild; child != nil; child = child.NextSibling {
		xhtml.Render(builder, child)
	}
}

func wrapPlainTextHTML(raw string) string {
	var builder strings.Builder
	builder.WriteString("<!doctype html>\n<html>\n<head>\n<meta charset=\"utf-8\">\n<title>Email Preview</title>\n</head>\n<body><pre>")
	builder.WriteString(htmlstd.EscapeString(raw))
	builder.WriteString("</pre></body>\n</html>")
	return builder.String()
}
