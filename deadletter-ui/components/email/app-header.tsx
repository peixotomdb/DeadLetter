"use client"

import { useState, type ReactNode, type ComponentType } from "react"
import { Loader2, Trash2, RefreshCcw, Settings, Volume2, VolumeX, Zap } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { ThemeToggle } from "@/components/theme-toggle"
import { cn } from "@/lib/utils"
import { Server, Inbox, Activity, Radio, Repeat, Trophy } from "lucide-react"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { Tooltip, TooltipContent, TooltipTrigger, TooltipProvider } from "@/components/ui/tooltip"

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
  emailHistory?: number[]
  achievements?: { unlocked: number; total: number }
  onOpenAchievements?: () => void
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
  cleanupLoading,
  listLoading,
  soundEnabled,
  onToggleSound,
  onRunCleanup,
  onRefresh,
  onOpenSettings,
  lastEvent,
  emailHistory = [],
  achievements,
  onOpenAchievements,
}: EmailAppHeaderProps) {
  const [cleanupOpen, setCleanupOpen] = useState(false)

  const triggerCleanup = (scope: CleanupScopeOption) => {
    onRunCleanup(scope)
    setCleanupOpen(false)
  }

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
      <Loader2 className="h-3.5 w-3.5 text-amber-500 animate-spin" aria-label="reconnecting" title="Reconnecting" />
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
      <div className="px-6 py-3 space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="text-2xl">📮</div>
            <div className="flex flex-col">
              <h1 className="text-lg font-semibold text-foreground leading-tight">deadLetter</h1>
              <p className="text-[11px] text-muted-foreground leading-tight">email testing for developers</p>
            </div>
            {summary.version && (
              <Badge variant="secondary" className="ml-2 text-[11px]">
                {summary.version}
              </Badge>
            )}
          </div>
          <TooltipProvider delayDuration={200}>
            <div className="flex items-center gap-1">
              {achievements && onOpenAchievements && (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      variant="ghost"
                      size="sm"
                      className="h-8 gap-2 text-muted-foreground hover:text-amber-500 hover:bg-amber-500/10 transition-colors mr-1"
                      onClick={onOpenAchievements}
                    >
                      <Trophy className="h-4 w-4" />
                      <span className="text-xs font-medium">
                        {achievements.unlocked}/{achievements.total}
                      </span>
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent side="bottom" className="text-xs">
                    Achievements
                  </TooltipContent>
                </Tooltip>
              )}

              <div className="flex items-center gap-1 pr-2 mr-2 border-r border-border/50">
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      variant="ghost"
                      size="sm"
                      className="h-8 gap-2 text-muted-foreground hover:text-foreground hover:bg-muted/50 transition-colors"
                      onClick={onRefresh}
                      disabled={listLoading}
                    >
                      <RefreshCcw className={cn("h-4 w-4", listLoading && "animate-spin")} />
                      <span className="text-xs font-medium">Refresh</span>
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent side="bottom" className="text-xs">
                    Refresh inbox
                  </TooltipContent>
                </Tooltip>

                <Popover open={cleanupOpen} onOpenChange={(open) => !cleanupLoading && setCleanupOpen(open)}>
                  <PopoverTrigger asChild>
                    <Button
                      variant="ghost"
                      size="sm"
                      className={cn(
                        "h-8 gap-2 text-muted-foreground hover:text-destructive hover:bg-destructive/10 transition-colors",
                        cleanupOpen && "text-destructive bg-destructive/10",
                      )}
                      disabled={cleanupLoading}
                    >
                      {cleanupLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
                      <span className="text-xs font-medium">Delete</span>
                    </Button>
                  </PopoverTrigger>
                  <PopoverContent
                    align="end"
                    className="w-72 space-y-3 border border-border/60 bg-background/95 shadow-lg"
                  >
                    <div className="space-y-1">
                      <p className="text-sm font-semibold text-foreground">Delete emails</p>
                      <p className="text-xs text-muted-foreground">Choose what to delete</p>
                    </div>
                    <div className="space-y-2">
                      <button
                        className="w-full text-left rounded-lg border border-border/50 bg-muted/30 hover:bg-muted/50 p-3 transition-colors disabled:opacity-50"
                        disabled={cleanupLoading}
                        onClick={() => triggerCleanup("retention")}
                      >
                        <p className="text-xs font-medium text-foreground">Expired only</p>
                        <p className="text-[11px] text-muted-foreground mt-0.5">
                          Delete emails older than {summary.retentionText}
                        </p>
                      </button>
                      <button
                        className="w-full text-left rounded-lg border border-destructive/30 bg-destructive/5 hover:bg-destructive/10 p-3 transition-colors disabled:opacity-50"
                        disabled={cleanupLoading}
                        onClick={() => triggerCleanup("all")}
                      >
                        <p className="text-xs font-medium text-destructive">Delete all</p>
                        <p className="text-[11px] text-muted-foreground mt-0.5">Permanently delete all stored emails</p>
                      </button>
                    </div>
                  </PopoverContent>
                </Popover>
              </div>

              <div className="flex items-center gap-0.5">
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      variant="ghost"
                      size="icon"
                      className={cn(
                        "h-8 w-8 text-muted-foreground hover:text-foreground hover:bg-muted/50 transition-colors",
                        soundEnabled && "text-foreground bg-muted/50",
                      )}
                      onClick={onToggleSound}
                    >
                      {soundEnabled ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent side="bottom" className="text-xs">
                    {soundEnabled ? "Mute sounds" : "Enable sounds"}
                  </TooltipContent>
                </Tooltip>

                <ThemeToggle />

                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-8 w-8 text-muted-foreground hover:text-foreground hover:bg-muted/50 transition-colors"
                      onClick={onOpenSettings}
                    >
                      <Settings className="h-4 w-4" />
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent side="bottom" className="text-xs">
                    Settings
                  </TooltipContent>
                </Tooltip>
              </div>
            </div>
          </TooltipProvider>
        </div>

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
