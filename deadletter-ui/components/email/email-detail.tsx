"use client"

import { CopyIconButton } from "@/components/email/shared/copy-icon-button"
import { CopyPill } from "@/components/email/shared/copy-pill"
import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import type { EmailRecord, HealthResponse, ReplayResult } from "@/lib/api/types"
import { formatTimestamp, splitRawSections } from "@/lib/format"
import { cn } from "@/lib/utils"
import { Clock, Copy, Download, Repeat, TriangleAlert, User } from "lucide-react"
import { useCallback, useEffect, useMemo, useState } from "react"
import { toast } from "sonner"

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

type BodyView = "html" | "text" | "raw"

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
  const [bodyView, setBodyView] = useState<BodyView>("html")

  const htmlBody = useMemo(() => {
    if (!email.parsed?.bodies) {
      return undefined
    }
    return email.parsed.bodies.find(
      (body) => body.content_type?.toLowerCase().includes("text/html") && !body.error && body.content,
    )
  }, [email.parsed?.bodies])

  const textBody = useMemo(() => {
    if (!email.parsed?.bodies) {
      return undefined
    }
    return email.parsed.bodies.find(
      (body) => body.content_type?.toLowerCase().includes("text/plain") && body.content && !body.error,
    )
  }, [email.parsed?.bodies])

  const selectDefaultBodyView = useCallback(() => {
    if (htmlBody) {
      return "html" as const
    }
    if (textBody) {
      return "text" as const
    }
    return "raw" as const
  }, [htmlBody, textBody])

  useEffect(() => {
    setBodyView(selectDefaultBodyView())
  }, [email.immutable.id, selectDefaultBodyView])

  const bodyViewOptions = useMemo(
    () => [
      { id: "html" as const, label: "HTML", available: Boolean(htmlBody) },
      { id: "text" as const, label: "Text", available: Boolean(textBody) },
      { id: "raw" as const, label: "Raw", available: true },
    ],
    [htmlBody, textBody],
  )

  const viewerDescription = useMemo(() => {
    switch (bodyView) {
      case "html":
        return "Rendered HTML body"
      case "text":
        return "Plain text fallback"
      default:
        return "Raw message payload"
    }
  }, [bodyView])

  const handleBodyViewChange = useCallback((view: BodyView) => {
    setBodyView(view)
  }, [])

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

      <Card className="p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex flex-wrap items-center gap-1 rounded-full border border-border/60 bg-background/70 p-1">
            {bodyViewOptions.map((option) => {
              const active = bodyView === option.id
              return (
                <button
                  key={option.id}
                  type="button"
                  disabled={!option.available && option.id !== "raw"}
                  onClick={() => handleBodyViewChange(option.id)}
                  className={cn(
                    "rounded-full border border-transparent px-3 py-1 text-xs font-medium transition",
                    active ? "bg-foreground/20 text-foreground border-2 border-foreground/80" : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {option.label}
                </button>
              )
            })}
          </div>
          <span className="text-xs text-muted-foreground">{viewerDescription}</span>
        </div>
        <div className="rounded-md border border-border/60 bg-muted/30 p-4 text-sm leading-6 text-foreground">
          {bodyView === "html" ? (
            htmlBody ? (
              <div className="max-h-[70vh] overflow-auto rounded-lg border border-border/60 bg-card">
                <iframe
                  className="h-[70vh] w-full"
                  srcDoc={htmlBody.content}
                  sandbox="allow-same-origin"
                  scrolling="auto"
                  title="email-html-preview"
                />
              </div>
            ) : htmlBodyError ? (
              <div className="text-sm text-destructive">{htmlBodyError}</div>
            ) : (
              <div className="text-sm text-muted-foreground">No HTML body detected.</div>
            )
          ) : bodyView === "text" ? (
            textBody ? (
              <div className="max-h-[70vh] overflow-auto rounded-lg border border-border/60 bg-background/70 p-4">
                <pre className="whitespace-pre-wrap font-mono text-xs sm:text-sm">{textBody.content}</pre>
              </div>
            ) : textBodyError ? (
              <div className="text-sm text-destructive">{textBodyError}</div>
            ) : (
              <div className="text-sm text-muted-foreground">No plain text body detected.</div>
            )
          ) : rawLoading ? (
            <div className="text-sm text-muted-foreground">Loading raw message…</div>
          ) : rawError ? (
            <div className="text-sm text-destructive">Failed to load raw email: {rawError}</div>
          ) : (
            <div className="max-h-[70vh] overflow-auto rounded-lg border border-border/60 bg-background/70 p-4">
              <pre className="whitespace-pre-wrap text-xs sm:text-sm font-mono text-foreground">
                {rawContent || rawBody}
              </pre>
            </div>
          )}
        </div>
        {rawHeaders && (
          <details className="rounded-lg border border-border/60 bg-background/70 p-3 text-sm">
            <summary className="cursor-pointer text-muted-foreground flex items-center gap-2">
              Raw headers
              <CopyIconButton value={rawHeaders} label="Copy raw headers" />
            </summary>
            <pre className="mt-2 whitespace-pre-wrap text-xs font-mono text-muted-foreground">{rawHeaders}</pre>
          </details>
        )}
      </Card>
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
