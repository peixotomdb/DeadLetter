"use client"

import type React from "react"

import { useCallback, useMemo } from "react"
import { toast } from "sonner"
import { CopyIconButton } from "@/components/email/shared/copy-icon-button"
import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import type { EmailRecord, HealthResponse, ReplayResult } from "@/lib/api/types"
import { formatTimestamp, splitRawSections } from "@/lib/format"
import { normalizeHtmlDocument } from "@/lib/html"
import { cn } from "@/lib/utils"
import { Clock, Code, Copy, Download, FileText, Repeat, TriangleAlert, ChevronDown, MoreHorizontal } from "lucide-react"
import { Tooltip, TooltipContent, TooltipTrigger, TooltipProvider } from "@/components/ui/tooltip"

const DOUBLE_NEWLINE = /\r?\n\r?\n/

function decodeQuotedPrintable(input: string) {
  const normalized = input.replace(/=\r?\n/g, "")
  const bytes: number[] = []
  for (let i = 0; i < normalized.length; i += 1) {
    const char = normalized[i]
    if (char === "=") {
      const hex = normalized.slice(i + 1, i + 3)
      if (/^[0-9A-Fa-f]{2}$/.test(hex)) {
        bytes.push(Number.parseInt(hex, 16))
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

  const jsonBody = useMemo(() => {
    if (!email.parsed?.bodies) return undefined
    return email.parsed.bodies.find(
      (body) => body.content_type?.toLowerCase().includes("json") && body.content && !body.error,
    )
  }, [email.parsed?.bodies])

  const prettyText = useMemo(() => {
    const src = jsonBody?.content ?? textBody?.content
    if (!src) return undefined
    const trimmed = src.trim()
    if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
      try {
        return JSON.stringify(JSON.parse(trimmed), null, 2)
      } catch {
        return src
      }
    }
    return src
  }, [jsonBody?.content, textBody?.content])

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

  return (
    <div className="space-y-6">
      <div className="space-y-4">
        <div className="flex items-start justify-between gap-4">
          <div className="flex-1 min-w-0 space-y-2">
            <h2 className="text-xl font-semibold text-foreground text-balance leading-tight">
              {email.immutable.headers?.subject || "(no subject)"}
            </h2>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
              <span className="font-medium text-foreground">{email.immutable.envelope.from || "unknown"}</span>
              <span className="text-muted-foreground/50">→</span>
              <span>{email.immutable.envelope.to?.join(", ") || "unknown"}</span>
            </div>
            <div className="flex items-center gap-3 text-xs text-muted-foreground">
              <span className="flex items-center gap-1.5">
                <Clock className="h-3 w-3" />
                {formatTimestamp(email.immutable.received_at)}
              </span>
              {email.derived.repeated && (
                <span className="inline-flex items-center gap-1 text-destructive">
                  <TriangleAlert className="h-3 w-3" />
                  Duplicate
                </span>
              )}
            </div>
          </div>
          <TooltipProvider delayDuration={200}>
            <div className="flex items-center gap-1">
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    variant="outline"
                    size="sm"
                    className="h-8 gap-1.5 bg-transparent"
                    onClick={onReplay}
                    disabled={replayLoading || !health?.replay?.config.enabled}
                  >
                    <Repeat className={cn("h-3.5 w-3.5", replayLoading && "animate-spin")} />
                    Replay
                  </Button>
                </TooltipTrigger>
                <TooltipContent side="bottom" className="text-xs">
                  Resend to relay target
                </TooltipContent>
              </Tooltip>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="ghost" size="icon" className="h-8 w-8">
                    <MoreHorizontal className="h-4 w-4" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem onClick={handleCopySubject} className="text-xs">
                    <Copy className="h-3.5 w-3.5 mr-2" />
                    Copy subject
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={() => onDownload("eml")} className="text-xs">
                    <Download className="h-3.5 w-3.5 mr-2" />
                    Download .eml
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={() => onDownload("json")} className="text-xs">
                    <FileText className="h-3.5 w-3.5 mr-2" />
                    Download .json
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          </TooltipProvider>
        </div>

        {lastReplayResult && lastReplayResult.id === email.immutable.id && (
          <div
            className={cn(
              "rounded-md px-3 py-2 text-xs",
              lastReplayResult.success
                ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
                : "bg-destructive/10 text-destructive",
            )}
          >
            Replay {lastReplayResult.success ? "succeeded" : "failed"} → {lastReplayResult.destination}
          </div>
        )}
      </div>

      <Card className="overflow-hidden border-border/50">
        {htmlContent ? (
          <iframe
            className="block h-[70vh] w-full border-0 bg-white"
            srcDoc={htmlContent}
            sandbox="allow-same-origin"
            scrolling="auto"
            title="email-html-preview"
          />
        ) : prettyText ? (
          <pre className="max-h-[70vh] overflow-auto whitespace-pre-wrap break-words p-6 font-mono text-xs leading-relaxed">
            {prettyText}
          </pre>
        ) : htmlBodyError ? (
          <div className="p-6 text-sm text-destructive">{htmlBodyError}</div>
        ) : (
          <div className="p-6 text-sm text-muted-foreground">No body detected.</div>
        )}
      </Card>

      <div className="space-y-2">
        {htmlContent && (textBody || textBodyError) && (
          <details className="group">
            <summary className="flex cursor-pointer select-none items-center gap-2 text-sm text-muted-foreground hover:text-foreground py-2 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50 px-1 -mx-1">
              <FileText className="h-4 w-4" />
              Plain text
              <ChevronDown className="h-3 w-3 ml-auto transition-transform group-open:rotate-180" />
            </summary>
            <div className="rounded-lg border border-border/50 bg-muted/30 p-4 mt-1">
              {textBody ? (
                <pre className="whitespace-pre-wrap font-mono text-xs">{textBody.content}</pre>
              ) : (
                <span className="text-sm text-destructive">{textBodyError}</span>
              )}
            </div>
          </details>
        )}

        <details className="group">
          <summary className="flex cursor-pointer items-center gap-2 text-sm text-muted-foreground hover:text-foreground py-2">
            <Code className="h-4 w-4" />
            Raw message
            <CopyIconButton value={rawContent || rawBody} label="Copy" />
            <ChevronDown className="h-3 w-3 ml-auto transition-transform group-open:rotate-180" />
          </summary>
          <div className="rounded-lg border border-border/50 bg-muted/30 p-4 mt-1">
            {rawLoading ? (
              <div className="space-y-2">
                <div className="h-2.5 w-[90%] rounded-sm bg-muted animate-pulse" />
                <div className="h-2.5 w-[70%] rounded-sm bg-muted animate-pulse" />
                <div className="h-2.5 w-[85%] rounded-sm bg-muted animate-pulse" />
                <div className="h-2.5 w-[60%] rounded-sm bg-muted animate-pulse" />
              </div>
            ) : rawError ? (
              <div className="text-sm text-destructive">{rawError}</div>
            ) : (
              <pre className="whitespace-pre-wrap text-xs font-mono max-h-[40vh] overflow-auto">
                {rawContent || rawBody}
              </pre>
            )}
          </div>
        </details>

        {rawHeaders && (
          <details className="group">
            <summary className="flex cursor-pointer select-none items-center gap-2 text-sm text-muted-foreground hover:text-foreground py-2 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50 px-1 -mx-1">
              <FileText className="h-4 w-4" />
              Headers
              <CopyIconButton value={rawHeaders} label="Copy" />
              <ChevronDown className="h-3 w-3 ml-auto transition-transform group-open:rotate-180" />
            </summary>
            <pre className="rounded-lg border border-border/50 bg-muted/30 p-4 mt-1 whitespace-pre-wrap text-xs font-mono text-muted-foreground max-h-[30vh] overflow-auto">
              {rawHeaders}
            </pre>
          </details>
        )}
      </div>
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
