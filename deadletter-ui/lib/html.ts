// Helpers to prepare captured HTML email bodies for the sandboxed preview.
const DOCTYPE_RE = /<!doctype html/i
const HTML_TAG_RE = /<html[\s>]/i
const STYLE_BLOCK_RE = /<style[\s\S]*?<\/style>/gi

function extractStyles(source: string): { styles: string[]; body: string } {
  const styles: string[] = []
  const body = source.replace(STYLE_BLOCK_RE, (match) => {
    styles.push(match)
    return ""
  })
  return { styles, body }
}

export function normalizeHtmlDocument(input: string | undefined | null): string | undefined {
  if (!input) {
    return input ?? undefined
  }

  const trimmed = input.trimStart()
  if (!trimmed) {
    return "<!doctype html><html><head><meta charset=\"utf-8\"></head><body></body></html>"
  }

  if (DOCTYPE_RE.test(trimmed) || HTML_TAG_RE.test(trimmed)) {
    return input
  }

  const { styles, body } = extractStyles(trimmed)
  const headContent = [`<meta charset=\"utf-8\">`, ...styles].join("")
  return `<!doctype html><html><head>${headContent}</head><body>${body}</body></html>`
}
