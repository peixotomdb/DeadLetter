"use client"

import { type ReactNode, type ComponentType } from "react"
import { Loader2, Zap } from "lucide-react"
import { cn } from "@/lib/utils"
import { Server, Inbox, Activity, Radio, Repeat } from "lucide-react"

export type HeaderSummary = {
  smtpStatus: string
  smtpAddr: string
  replayEnabled: boolean
  replayTargetLabel: string
  replayStatusLabel: string
  emailsToday: number
  lastEmailAgo: string
  serverUptimeLabel: string
  version?: string
  eventStatusLabel: string
  eventStatusVariant: "accent" | "warn" | "default"
  retentionText: string
}

type EmailAppHeaderProps = {
  summary: HeaderSummary
  lastEvent: string
  emailHistory?: number[]
}

function MiniSparkline({ data, className }: { data: number[]; className?: string }) {
  const max = Math.max(...data, 1)
  const normalized = data.map((v) => (v / max) * 100)

  return (
    <div className={cn("flex items-end gap-px h-4", className)}>
      {normalized.map((height, i) => (
        <div
          key={i}
          className="w-1 bg-primary/60 rounded-sm transition-all duration-300"
          style={{ height: `${Math.max(height, 8)}%` }}
        />
      ))}
    </div>
  )
}

export function EmailAppHeader({
  summary,
  lastEvent,
  emailHistory = [],
}: EmailAppHeaderProps) {
  const replayIndicator = summary.replayEnabled ? (
    <span
      className="h-2 w-2 rounded-full bg-emerald-400 animate-pulse"
      aria-label="replay enabled"
      title="Replay enabled"
    />
  ) : (
    <span className="relative flex h-2 w-2" aria-label="replay disabled" title="Replay disabled">
      <span className="summary-dot absolute inline-flex h-full w-full rounded-full bg-amber-400 opacity-60"></span>
      <span className="relative inline-flex h-2 w-2 rounded-full bg-amber-400" />
    </span>
  )

  const eventIndicator =
    summary.eventStatusVariant === "warn" ? (
      <Loader2 className="h-3.5 w-3.5 text-amber-500 animate-spin" aria-label="reconnecting">
        <title>Reconnecting</title>
      </Loader2>
    ) : summary.eventStatusVariant === "accent" ? (
      <span
        className="h-2 w-2 rounded-full bg-emerald-400 animate-pulse"
        aria-label="event stream live"
        title="Event stream live"
      />
    ) : undefined

  const serverOnline = summary.serverUptimeLabel !== "—"
  const serverIndicator = serverOnline ? (
    <span
      className="h-2 w-2 rounded-full bg-emerald-400 animate-pulse"
      aria-label="server online"
      title="Server online"
    />
  ) : (
    <span className="relative flex h-2 w-2" aria-label="server offline" title="Server offline">
      <span className="summary-dot absolute inline-flex h-full w-full rounded-full bg-amber-400 opacity-60"></span>
      <span className="relative inline-flex h-2 w-2 rounded-full bg-amber-400" />
    </span>
  )

  return (
    <header className="border-b border-border bg-background/95 backdrop-blur">
      <div className="px-6 py-2">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs">
            <StatItem icon={Server} label="SMTP">
              <span className="font-medium text-foreground">{summary.smtpStatus}</span>
              <span className="text-muted-foreground">{summary.smtpAddr || "—"}</span>
            </StatItem>
            <StatItem icon={Repeat} label="Replay">
              {replayIndicator}
              <span className={cn("font-medium", summary.replayEnabled ? "text-foreground" : "text-amber-500")}>
                {summary.replayStatusLabel}
              </span>
            </StatItem>
            <StatItem icon={Inbox} label="Today">
              <span className="font-medium text-foreground">{summary.emailsToday}</span>
              {emailHistory.length > 0 && <MiniSparkline data={emailHistory} className="ml-1" />}
            </StatItem>
            <StatItem icon={Activity} label="Uptime">
              {serverIndicator}
              <span className="font-medium text-foreground">{summary.serverUptimeLabel}</span>
            </StatItem>
            <StatItem icon={Radio} label="Events">
              {eventIndicator}
              <span className="font-medium text-foreground">{summary.eventStatusLabel}</span>
            </StatItem>
          </div>

          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <Zap className="h-3 w-3" />
            <span className="truncate max-w-[300px]">{lastEvent}</span>
          </div>
        </div>
      </div>
    </header>
  )
}

type StatItemProps = {
  icon: ComponentType<{ className?: string }>
  label: string
  children: ReactNode
}

function StatItem({ icon: Icon, label, children }: StatItemProps) {
  return (
    <div className="inline-flex items-center gap-2 whitespace-nowrap pr-4 mr-4 border-r border-border/60 last:border-r-0 last:pr-0 last:mr-0">
      <Icon className="h-3.5 w-3.5 text-muted-foreground" />
      <span className="text-[10px] uppercase tracking-wide text-muted-foreground">{label}</span>
      <div className="inline-flex items-center gap-2 text-xs text-muted-foreground/80">{children}</div>
    </div>
  )
}
