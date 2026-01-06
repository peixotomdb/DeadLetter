"use client"

import { useCallback, useMemo } from "react"
import { toast } from "sonner"
import { CopyIconButton } from "@/components/email/shared/copy-icon-button"
import { CopyPill } from "@/components/email/shared/copy-pill"
import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import type { EmailRecord, HealthResponse, ReplayResult } from "@/lib/api/types"
import { formatTimestamp, splitRawSections } from "@/lib/format"
import { normalizeHtmlDocument } from "@/lib/html"
import { cn } from "@/lib/utils"
import { Clock, Code, Copy, Download, FileText, Monitor, Repeat, TriangleAlert, User } from "lucide-react"

const DOUBLE_NEWLINE = /\r?\n\r?\n/

function decodeQuotedPrintable(input: string) {
  const normalized = input.replace(/=\r?\n/g, "")
  const bytes: number[] = []
  for (let i = 0; i < normalized.length; i += 1) {
    const char = normalized[i]
    if (char === "=") {
      const hex = normalized.slice(i + 1, i + 3)
      if (/^[0-9A-Fa-f]{2}$/.test(hex)) {
        bytes.push(parseInt(hex, 16))
        i += 2
        continue
      }
    }
    bytes.push(char.charCodeAt(0))
  }
  return new TextDecoder().decode(Uint8Array.from(bytes))
}

function decodeBase64(input: string) {
  const normalized = input.replace(/\s+/g, "")
  if (typeof window !== "undefined" && typeof window.atob === "function") {
    try {
      const binary = window.atob(normalized)
      const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0))
      return new TextDecoder().decode(bytes)
    } catch {
      return ""
    }
  }
  try {
    return Buffer.from(normalized, "base64").toString("utf-8")
  } catch {
    return ""
  }
}

function escapeBoundary(boundary: string) {
  return boundary.replace(/[-/\\^$*+?.()|[\]{}]/g, "\\$&")
}

function extractHtmlFromRaw(raw: string) {
  if (!raw) {
    return undefined
  }
  const boundaryMatch = raw.match(/boundary="?([^"\n\r]+)"?/i)
  const boundary = boundaryMatch?.[1]
  const sections = boundary ? raw.split(new RegExp(`--${escapeBoundary(boundary)}`)) : [raw]
  for (const section of sections) {
    if (!/content-type:\s*text\/html/i.test(section)) {
      continue
    }
    const [headersPart, ...bodyParts] = section.split(DOUBLE_NEWLINE)
    if (!bodyParts.length) {
      continue
    }
    const body = bodyParts.join("\n\n").trim()
    if (!body) {
      continue
    }
    const encodingMatch = headersPart.match(/content-transfer-encoding:\s*([^\s]+)/i)
    const encoding = encodingMatch?.[1]?.toLowerCase()
    if (encoding === "quoted-printable") {
      return decodeQuotedPrintable(body)
    }
    if (encoding === "base64") {
      return decodeBase64(body)
    }
    return body
  }
  const htmlIndex = raw.toLowerCase().indexOf("<html")
  if (htmlIndex !== -1) {
    const snippet = raw.slice(htmlIndex)
    return decodeQuotedPrintable(snippet)
  }
  return undefined
}

type EmailDetailProps = {
  email: EmailRecord
  health: HealthResponse | null
  rawBody: string
  rawLoading: boolean
  rawError: string | null
  replayLoading: boolean
  onReplay: () => void
  onDownload: (type: "eml" | "json") => void
  lastReplayResult: ReplayResult | null
}

export function EmailDetail({
  email,
  health,
  rawBody,
  rawLoading,
  rawError,
  replayLoading,
  onReplay,
  onDownload,
  lastReplayResult,
}: EmailDetailProps) {
  const htmlBody = useMemo(() => {
    if (!email.parsed?.bodies) {
      return undefined
    }
    return email.parsed.bodies.find(
      (body) => body.content_type?.toLowerCase().includes("text/html") && !body.error && body.content,
    )
  }, [email.parsed?.bodies])

  const rawHtmlFallback = useMemo(() => {
    if (htmlBody?.content) {
      return undefined
    }
    return extractHtmlFromRaw(rawBody)
  }, [htmlBody?.content, rawBody])

  const htmlContent = useMemo(() => {
    const content = htmlBody?.content ?? rawHtmlFallback
    return normalizeHtmlDocument(content)
  }, [htmlBody?.content, rawHtmlFallback])

  const textBody = useMemo(() => {
    if (!email.parsed?.bodies) {
      return undefined
    }
    return email.parsed.bodies.find(
      (body) => body.content_type?.toLowerCase().includes("text/plain") && body.content && !body.error,
    )
  }, [email.parsed?.bodies])

  const handleCopySubject = useCallback(async () => {
    const subject = email.immutable.headers?.subject
    if (!subject || typeof navigator === "undefined" || !navigator.clipboard) {
      return
    }
    try {
      await navigator.clipboard.writeText(subject)
      toast.success("Subject copied")
    } catch {
      toast.error("Copy failed")
    }
  }, [email.immutable.headers?.subject])

  const { headers: rawHeaders, body: rawContent } = useMemo(() => splitRawSections(rawBody), [rawBody])

  const htmlBodyError = useMemo(() => {
    if (!email.parsed?.bodies) {
      return undefined
    }
    const match = email.parsed.bodies.find(
      (body) => body.content_type?.toLowerCase().includes("text/html") && body.error,
    )
    return match?.error
  }, [email.parsed?.bodies])

  const textBodyError = useMemo(() => {
    if (!email.parsed?.bodies) {
      return undefined
    }
    const match = email.parsed.bodies.find(
      (body) => body.content_type?.toLowerCase().includes("text/plain") && body.error,
    )
    return match?.error
  }, [email.parsed?.bodies])

  const htmlPreviewHint = htmlBody?.content
    ? "Rendered body"
    : rawHtmlFallback
      ? "Extracted from raw payload"
      : "HTML payload unavailable"

  return (
    <div className="space-y-6">
      <div className="space-y-4">
        <div className="flex flex-wrap items-start gap-4">
          <div className="flex-1 min-w-0 space-y-2">
            <h2 className="text-2xl font-semibold text-foreground text-balance">{email.immutable.headers?.subject || "(no subject)"}</h2>
            <p className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
              <User className="h-3.5 w-3.5" />
              <span>{email.immutable.envelope.from || "unknown"}</span>
              <span className="text-muted-foreground/50">→</span>
              <span>{email.immutable.envelope.to?.join(", ") || "unknown"}</span>
            </p>
            <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
              <Clock className="h-3 w-3" />
              <span>{formatTimestamp(email.immutable.received_at)}</span>
              {email.derived.repeated && (
                <span className="inline-flex items-center gap-1 rounded-full border border-destructive/40 bg-destructive/5 px-2 py-0.5 text-[10px] font-semibold text-destructive">
                  <TriangleAlert className="h-3 w-3" />
                  Duplicate
                </span>
              )}
            </div>
          </div>
          <div className="flex flex-col items-end gap-1 text-right">
            <span className="text-[10px] uppercase tracking-wide text-muted-foreground">Message ID</span>
            <div className="inline-flex items-center gap-1 rounded border border-border/50 bg-background/70 px-2 py-1 font-mono text-[11px] text-foreground">
              <span className="truncate max-w-[200px]">{email.immutable.id}</span>
              <CopyIconButton value={email.immutable.id} label="Copy message ID" />
            </div>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            className="gap-2"
            onClick={onReplay}
            disabled={replayLoading || !health?.replay?.config.enabled}
          >
            <Repeat className={cn("h-4 w-4", replayLoading && "animate-spin")} />
            {replayLoading ? "Replaying…" : "Replay"}
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" size="sm" className="gap-2">
                <Download className="h-4 w-4" />
                Export
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuLabel>Download</DropdownMenuLabel>
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={() => onDownload("eml")}>Raw .eml</DropdownMenuItem>
              <DropdownMenuItem onClick={() => onDownload("json")}>Metadata .json</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <Button variant="ghost" size="sm" className="gap-2" onClick={handleCopySubject}>
            <Copy className="h-4 w-4" />
            Copy subject
          </Button>
        </div>
      </div>

      <div className="grid gap-3 md:grid-cols-2">
        <Field label="From">
          <CopyPill value={email.immutable.envelope.from} fallback="unknown" mono />
        </Field>
        <Field label="To">
          <CopyPill
            value={email.immutable.envelope.to?.join(", ") ?? ""}
            fallback="No recipients"
            mono
          />
        </Field>
      </div>

      {lastReplayResult && lastReplayResult.id === email.immutable.id && (
        <div
          className={cn(
            "rounded-lg border px-3 py-2 text-xs",
            lastReplayResult.success ? "border-emerald-500/40 text-emerald-500" : "border-destructive/50 text-destructive",
          )}
        >
          Last replay {lastReplayResult.success ? "succeeded" : "failed"} to {lastReplayResult.destination}
        </div>
      )}

      <Card className="overflow-hidden border border-border/70">
        <div className="flex items-center justify-between border-b border-border/60 bg-background/70 px-4 py-2">
          <div className="flex items-center gap-2 text-[11px] uppercase tracking-wide text-muted-foreground">
            <Monitor className="h-3.5 w-3.5" />
            <span>HTML preview</span>
          </div>
          <span className="text-[11px] text-muted-foreground">{htmlPreviewHint}</span>
        </div>
        <div className="bg-muted/30 p-4 text-sm leading-6 text-foreground">
          {htmlContent ? (
            <div className="max-h-[75vh] overflow-auto rounded-xl border border-border/60 bg-card shadow-inner">
              <iframe
                className="h-[75vh] w-full rounded-[inherit]"
                srcDoc={htmlContent}
                sandbox="allow-same-origin"
                scrolling="auto"
                title="email-html-preview"
              />
            </div>
          ) : htmlBodyError ? (
            <div className="text-sm text-destructive">{htmlBodyError}</div>
          ) : (
            <div className="text-sm text-muted-foreground">
              No HTML body detected. Use the plain text or raw sections below.
            </div>
          )}
        </div>
      </Card>

      {(textBody || textBodyError) && (
        <details className="group rounded-lg border border-border/60 bg-background/70 p-3 text-sm">
          <summary className="flex cursor-pointer items-center gap-2 text-muted-foreground">
            <FileText className="h-4 w-4" />
            Plain text body
            <span className="ml-auto text-[10px] uppercase tracking-wide text-muted-foreground/70 group-open:text-foreground">
              {textBody ? "Shown" : "Unavailable"}
            </span>
          </summary>
          <div className="mt-3 rounded-md border border-border/60 bg-background/90 p-3">
            {textBody ? (
              <pre className="whitespace-pre-wrap font-mono text-xs sm:text-sm">{textBody.content}</pre>
            ) : (
              <span className="text-sm text-destructive">{textBodyError ?? "No plain text body detected."}</span>
            )}
          </div>
        </details>
      )}

      <Card className="overflow-hidden border border-border/70">
        <div className="flex items-center justify-between border-b border-border/60 bg-background/70 px-4 py-2">
          <div className="flex items-center gap-2 text-[11px] uppercase tracking-wide text-muted-foreground">
            <Code className="h-3.5 w-3.5" />
            <span>Raw message</span>
          </div>
          <CopyIconButton value={rawContent || rawBody} label="Copy raw message" />
        </div>
        <div className="bg-background/80 p-4 text-sm leading-6 text-foreground">
          {rawLoading ? (
            <div className="text-sm text-muted-foreground">Loading raw message…</div>
          ) : rawError ? (
            <div className="text-sm text-destructive">Failed to load raw email: {rawError}</div>
          ) : (
            <div className="max-h-[60vh] overflow-auto rounded-lg border border-border/60 bg-background/70 p-4">
              <pre className="whitespace-pre-wrap text-xs sm:text-sm font-mono text-foreground">
                {rawContent || rawBody}
              </pre>
            </div>
          )}
        </div>
      </Card>

      {rawHeaders && (
        <details className="rounded-lg border border-border/60 bg-background/70 p-3 text-sm">
          <summary className="cursor-pointer text-muted-foreground flex items-center gap-2">
            Raw headers
            <CopyIconButton value={rawHeaders} label="Copy raw headers" />
          </summary>
          <pre className="mt-2 whitespace-pre-wrap text-xs font-mono text-muted-foreground">{rawHeaders}</pre>
        </details>
      )}
    </div>
  )
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1 text-xs">
      <span className="text-[11px] uppercase tracking-wide text-muted-foreground">{label}</span>
      {children}
    </div>
  )
}
