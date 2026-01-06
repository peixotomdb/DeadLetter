"use client"

import { useState, type ReactNode } from "react"
import { Trash2, RefreshCcw, Settings, Sparkles, Volume2, VolumeX } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { SummaryCard } from "@/components/email/summary-card"
import { ThemeToggle } from "@/components/theme-toggle"
import { cn } from "@/lib/utils"
import { Server, Inbox, Activity, Radio, Repeat } from "lucide-react"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"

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

type CleanupScopeOption = "retention" | "all"

type EmailAppHeaderProps = {
  summary: HeaderSummary
  cleanupLoading: boolean
  listLoading: boolean
  soundEnabled: boolean
  onToggleSound: () => void
  onRunCleanup: (scope: CleanupScopeOption) => void
  onRefresh: () => void
  onOpenSettings: () => void
  lastEvent: string
}

export function EmailAppHeader({
  summary,
  cleanupLoading,
  listLoading,
  soundEnabled,
  onToggleSound,
  onRunCleanup,
  onRefresh,
  onOpenSettings,
  lastEvent,
}: EmailAppHeaderProps) {
  const [cleanupOpen, setCleanupOpen] = useState(false)

  const triggerCleanup = (scope: CleanupScopeOption) => {
    onRunCleanup(scope)
    setCleanupOpen(false)
  }

  return (
    <header className="border-b border-border bg-background/95 backdrop-blur">
      <div className="px-6 py-4 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="text-2xl">📮</div>
            <div className="flex flex-col">
              <h1 className="text-lg font-semibold text-foreground leading-tight">deadLetter (in develop)</h1>
              <p className="text-[11px] text-muted-foreground leading-tight">email testing for developers</p>
            </div>
            {summary.version && (
              <Badge variant="secondary" className="ml-2 text-[11px]">
                {summary.version}
              </Badge>
            )}
          </div>
          <div className="flex flex-col items-stretch gap-2 text-right">
            <div className="flex flex-wrap items-center justify-end gap-2">
              <div className="flex items-center justify-end gap-2 text-[11px] text-muted-foreground">
                <Sparkles className="h-3.5 w-3.5 text-foreground" />
                <span className="uppercase tracking-wide">Last event</span>
                <span className="truncate text-foreground max-w-xs">{lastEvent}</span>
              </div>
              <Popover open={cleanupOpen} onOpenChange={(open) => !cleanupLoading && setCleanupOpen(open)}>
                <PopoverTrigger asChild>
                  <Button variant="outline" size="sm" disabled={cleanupLoading}>
                    <Trash2 className="h-4 w-4 mr-2" />
                    {cleanupLoading ? "Deleting..." : "Delete"}
                  </Button>
                </PopoverTrigger>
                <PopoverContent align="end" className="w-72 space-y-3 border border-border/60 bg-background/95 shadow-lg">
                  <div className="space-y-1 border-foreground">
                    <p className="text-sm font-semibold text-foreground">Manual cleanup</p>
                    <p className="text-xs text-muted-foreground">Choose what you want to delete.</p>
                  </div>
                  <div className="rounded-lg border border-foreground/30 bg-background/90 p-3 space-y-2">
                    <p className="text-xs font-semibold text-foreground">Retention only ({summary.retentionText})</p>
                    <p className="text-[11px] text-muted-foreground">
                      Deletes only messages older than {summary.retentionText}.
                    </p>
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={cleanupLoading}
                      onClick={() => triggerCleanup("retention")}
                    >
                      Cleanup expired
                    </Button>
                  </div>
                  <div className="rounded-lg border border-destructive/40 bg-destructive/5 p-3 space-y-2">
                    <p className="text-xs font-semibold text-destructive">Delete everything</p>
                    <p className="text-[11px] text-muted-foreground">
                      Full purge — wipes every stored email and frees disk space.
                    </p>
                    <Button
                      variant="destructive"
                      size="sm"
                      disabled={cleanupLoading}
                      onClick={() => triggerCleanup("all")}
                    >
                      Delete all
                    </Button>
                  </div>
                </PopoverContent>
              </Popover>
              <Button variant="outline" size="sm" onClick={onRefresh} disabled={listLoading}>
                <RefreshCcw className="h-4 w-4 mr-2" />
                Refresh
              </Button>
              <Button
                variant="outline"
                size="icon"
                className={cn(
                  "h-8 w-8 border-border/60 text-muted-foreground hover:text-foreground",
                  soundEnabled && "border-foreground/60 bg-foreground/5 text-foreground",
                )}
                onClick={onToggleSound}
                aria-label={soundEnabled ? "Mute inbox sounds" : "Enable inbox sounds"}
              >
                {soundEnabled ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
              </Button>
              <ThemeToggle />
              <Button variant="ghost" size="icon" className="h-8 w-8" onClick={onOpenSettings} aria-label="Open settings">
                <Settings className="h-4 w-4" />
              </Button>
            </div>
          </div>
        </div>

        <div className="grid gap-2 text-xs sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
          <SummaryCard icon={Server} title="Delivery endpoints">
            <SummaryRow label={summary.smtpAddr || "Not reported"} value={summary.smtpStatus} />
          </SummaryCard>
          <SummaryCard icon={Repeat} title="Replay" variant={summary.replayEnabled ? "accent" : "warn"}>
            <SummaryRow
              label={summary.replayTargetLabel}
              value={summary.replayStatusLabel}
              valueClass={summary.replayEnabled ? "text-emerald-500" : "text-destructive"}
            />
          </SummaryCard>
          <SummaryCard icon={Inbox} title="Inbox today" variant="accent">
            <p className="text-sm font-semibold text-foreground">{summary.emailsToday}</p>
          </SummaryCard>
          <SummaryCard icon={Activity} title="Server uptime" variant="accent">
            <p className="text-sm font-semibold text-foreground">{summary.serverUptimeLabel}</p>
          </SummaryCard>
          <SummaryCard icon={Radio} title="Event stream" variant={summary.eventStatusVariant}>
            <p className="text-sm font-semibold text-foreground">{summary.eventStatusLabel}</p>
            {/* <SummaryHint>{summary.eventStatusVariant === "accent" ? "Listening for updates" : "Awaiting connection"}</SummaryHint> */}
          </SummaryCard>
        </div>
      </div>
    </header>
  )
}

function SummaryRow({ label, value, valueClass }: { label: string; value: ReactNode; valueClass?: string }) {
  return (
    <div className="flex items-center justify-between gap-2 text-[11px]">
      <span className="text-muted-foreground">{label}</span>
      <span className={cn("font-semibold text-foreground", valueClass)}>{value}</span>
    </div>
  )
}

function SummaryHint({ children }: { children: ReactNode }) {
  return <p className="text-[10px] text-muted-foreground truncate">{children}</p>
}
