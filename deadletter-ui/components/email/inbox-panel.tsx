"use client"

import { useEffect, useMemo, useRef, useState } from "react"
import { Inbox, Search, RefreshCcw, TriangleAlert, Clock, ChevronDown, Check, Trash2, Sparkles } from "lucide-react"
import { TemplateGallery } from "@/components/email/template-gallery"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Input } from "@/components/ui/input"
import { EmptyState } from "@/components/email/empty-state"
import { cn } from "@/lib/utils"
import type { EmailRecord, HealthResponse } from "@/lib/api/types"
import { formatTimestamp, getSenderInitials } from "@/lib/format"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { Skeleton } from "@/components/ui/skeleton"

const ROW_HEIGHT = 60
const OVERSCAN = 8

type FilterOption = "all" | "read" | "unread"
type SortOption = "time" | "sender"

const AVATAR_COLORS = [
  { bg: "bg-rose-500/90", text: "text-white" },
  { bg: "bg-orange-500/90", text: "text-white" },
  { bg: "bg-amber-500/90", text: "text-white" },
  { bg: "bg-emerald-500/90", text: "text-white" },
  { bg: "bg-teal-500/90", text: "text-white" },
  { bg: "bg-cyan-500/90", text: "text-white" },
  { bg: "bg-sky-500/90", text: "text-white" },
  { bg: "bg-blue-500/90", text: "text-white" },
  { bg: "bg-indigo-500/90", text: "text-white" },
  { bg: "bg-violet-500/90", text: "text-white" },
  { bg: "bg-purple-500/90", text: "text-white" },
  { bg: "bg-fuchsia-500/90", text: "text-white" },
  { bg: "bg-pink-500/90", text: "text-white" },
]

function getSenderColor(sender: string) {
  let hash = 0
  for (let i = 0; i < sender.length; i++) {
    const char = sender.charCodeAt(i)
    hash = (hash << 5) - hash + char
    hash = hash & hash
  }
  return AVATAR_COLORS[Math.abs(hash) % AVATAR_COLORS.length]
}

type InboxPanelProps = {
  emails: EmailRecord[]
  filteredEmails: EmailRecord[]
  searchQuery: string
  onSearchChange: (value: string) => void
  filterStatus: FilterOption
  onFilterChange: (value: FilterOption) => void
  filterCounts: Record<FilterOption, number>
  sortBy: SortOption
  onSortChange: (value: SortOption) => void
  listError: string | null
  listLoading: boolean
  sseStatus: "connecting" | "connected" | "reconnecting" | "offline"
  health: HealthResponse | null
  readIds: Set<string>
  highlightedIds: Set<string>
  replayActiveIds: Set<string>
  replayErrorIds: Set<string>
  selectedEmailId?: string
  onSelectEmail: (email: EmailRecord) => void
  onRefresh: () => void
  onRunCleanup: (scope: "retention" | "all") => void
  cleanupLoading: boolean
}

export function InboxPanel({
  emails,
  filteredEmails,
  searchQuery,
  onSearchChange,
  filterStatus,
  onFilterChange,
  filterCounts,
  sortBy,
  onSortChange,
  listError,
  listLoading,
  sseStatus,
  health,
  readIds,
  highlightedIds,
  replayActiveIds,
  replayErrorIds,
  selectedEmailId,
  onSelectEmail,
  onRefresh,
  onRunCleanup,
  cleanupLoading,
}: InboxPanelProps) {
  const scrollRef = useRef<HTMLDivElement>(null)
  const [viewportH, setViewportH] = useState(0)
  const [scrollTop, setScrollTop] = useState(0)
  const rafRef = useRef<number | null>(null)

  useEffect(() => {
    const el = scrollRef.current
    if (!el) return
    setViewportH(el.clientHeight)
    if (typeof ResizeObserver === "undefined") return
    const ro = new ResizeObserver(() => setViewportH(el.clientHeight))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  useEffect(() => {
    const el = scrollRef.current
    if (!el) return
    const onScroll = () => {
      if (rafRef.current != null) return
      rafRef.current = requestAnimationFrame(() => {
        rafRef.current = null
        setScrollTop(el.scrollTop)
      })
    }
    el.addEventListener("scroll", onScroll, { passive: true })
    return () => {
      el.removeEventListener("scroll", onScroll)
      if (rafRef.current != null) cancelAnimationFrame(rafRef.current)
    }
  }, [])

  const total = filteredEmails.length
  const startIndex = Math.max(0, Math.floor(scrollTop / ROW_HEIGHT) - OVERSCAN)
  const visibleCount = Math.ceil((viewportH || 600) / ROW_HEIGHT) + OVERSCAN * 2
  const endIndex = Math.min(total, startIndex + visibleCount)
  const visibleEmails = filteredEmails.slice(startIndex, endIndex)

  const showSkeletons = listLoading && !emails.length

  const inboxEmptyState = useMemo(() => {
    if (showSkeletons) {
      return null
    }
    if (listError) {
      return {
        title: "Inbox jammed",
        subtitle: listError,
      }
    }
    if (!emails.length) {
      if (sseStatus !== "connected") {
        return { title: "SSE warming up…", subtitle: "Reconnecting to the backend stream." }
      }
      return {
        title: "Waiting for your first mistake",
        subtitle: "SMTP is quiet. For now.",
      }
    }
    if (!filteredEmails.length) {
      return {
        title: "No matches",
        subtitle: "Try a different search or reset your filters.",
      }
    }
    return null
  }, [emails.length, filteredEmails.length, listError, showSkeletons, sseStatus])

  const filterSortLabel = useMemo(() => {
    const filterLabel = filterStatus === "all" ? "All" : filterStatus === "read" ? "Read" : "Unread"
    const sortLabel = sortBy === "time" ? "Newest" : "A→Z"
    return `${filterLabel} · ${sortLabel}`
  }, [filterStatus, sortBy])

  return (
    <div className="w-80 border-r border-border flex flex-col bg-muted/30">
      <div className="px-3 py-3 border-b border-border space-y-3 shrink-0 bg-background">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Inbox className="h-4 w-4 text-muted-foreground" />
            <span className="font-medium text-sm text-foreground">Inbox</span>
            <Badge variant="secondary" className="text-[10px] px-1.5 py-0">
              {filteredEmails.length}
            </Badge>
            <Button
              variant="ghost"
              size="icon"
              className="group h-7 w-7 press"
              onClick={onRefresh}
              aria-label="Refresh inbox"
            >
              <RefreshCcw className={cn("h-3.5 w-3.5 transition-transform duration-300 group-hover:-rotate-180", listLoading && "animate-spin group-hover:rotate-0")} />
            </Button>
            <TemplateGallery
              trigger={
                <Button
                  variant="ghost"
                  size="icon"
                  className="group h-7 w-7 press hover:!text-[var(--accent-red)]"
                  aria-label="Send test email"
                  title="Send test email"
                >
                  <Sparkles className="h-3.5 w-3.5 transition-transform duration-300 group-hover:scale-110 group-hover:rotate-12" />
                </Button>
              }
            />
            <Popover>
              <PopoverTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  className="group h-7 w-7 hover:text-destructive press"
                  disabled={cleanupLoading}
                  aria-label="Delete emails"
                >
                  <Trash2 className="h-3.5 w-3.5 transition-transform duration-200 group-hover:scale-110 group-hover:-translate-y-[1px]" />
                </Button>
              </PopoverTrigger>
              <PopoverContent align="start" className="w-40 p-1">
                <button
                  type="button"
                  className="w-full rounded-sm px-2 py-1.5 text-xs text-left hover:bg-destructive/10 hover:text-destructive transition-colors"
                  onClick={() => onRunCleanup("retention")}
                >
                  Expired only
                </button>
                <button
                  type="button"
                  className="w-full rounded-sm px-2 py-1.5 text-xs text-left hover:bg-destructive/10 hover:text-destructive transition-colors"
                  onClick={() => onRunCleanup("all")}
                >
                  Delete all
                </button>
              </PopoverContent>
            </Popover>
          </div>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="ghost"
                size="sm"
                className="h-7 px-2 text-xs text-muted-foreground hover:text-foreground gap-1"
              >
                {filterSortLabel}
                <ChevronDown className="h-3 w-3" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-40">
              <DropdownMenuItem onClick={() => onFilterChange("all")} className="text-xs justify-between">
                All <span className="text-muted-foreground">{filterCounts.all}</span>
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => onFilterChange("unread")} className="text-xs justify-between">
                Unread <span className="text-muted-foreground">{filterCounts.unread}</span>
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => onFilterChange("read")} className="text-xs justify-between">
                Read <span className="text-muted-foreground">{filterCounts.read}</span>
              </DropdownMenuItem>
              <div className="h-px bg-border my-1" />
              <DropdownMenuItem onClick={() => onSortChange("time")} className="text-xs justify-between">
                Newest first {sortBy === "time" && <Check className="h-3 w-3" />}
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => onSortChange("sender")} className="text-xs justify-between">
                Sender A→Z {sortBy === "sender" && <Check className="h-3 w-3" />}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>

        <div className="relative">
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
          <Input
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Search..."
            className="pl-8 pr-8 h-8 text-xs bg-muted/50 border-transparent focus:border-border focus:bg-background"
          />
          {searchQuery && (
            <button
              type="button"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground text-sm"
              onClick={() => onSearchChange("")}
              aria-label="Clear search"
            >
              ×
            </button>
          )}
        </div>
      </div>

      <div className="flex-1 flex flex-col overflow-hidden">
        {listError && (
          <div className="mx-2 my-2 rounded-lg border border-destructive/40 bg-destructive/5 px-3 py-2 text-xs text-destructive">
            Failed to load emails.
          </div>
        )}
        {showSkeletons ? (
          <div className="flex-1 overflow-hidden px-3 py-2 space-y-2">
            {Array.from({ length: 10 }).map((_, i) => (
              <div key={i} className="flex items-center gap-3 py-1.5" style={{ opacity: 1 - i * 0.08 }}>
                <Skeleton className="h-7 w-7 rounded-full shrink-0" />
                <div className="flex-1 space-y-1.5">
                  <Skeleton className="h-3 w-[75%]" />
                  <Skeleton className="h-2.5 w-[45%]" />
                </div>
              </div>
            ))}
          </div>
        ) : inboxEmptyState ? (
          <div className="p-2">
            <EmptyState
              compact
              icon={<Inbox className="h-5 w-5 text-muted-foreground" />}
              title={inboxEmptyState.title}
              subtitle={inboxEmptyState.subtitle}
            />
          </div>
        ) : (
          <div ref={scrollRef} className="flex-1 overflow-y-auto">
            <div style={{ height: total * ROW_HEIGHT, position: "relative" }}>
              {visibleEmails.map((email, i) => {
                const rowIndex = startIndex + i
                const emailId = email.immutable.id
                const from = email.immutable.envelope.from || "unknown"
                const subject = email.immutable.headers?.subject || "(no subject)"
                const isSelected = selectedEmailId === emailId
                const isRead = readIds.has(emailId)
                const repeated = email.derived.repeated
                const isFresh = highlightedIds.has(emailId)
                const isReplaying = replayActiveIds.has(emailId)
                const hasReplayError = replayErrorIds.has(emailId)
                const initials = getSenderInitials(from)
                const avatarColor = getSenderColor(from)

                return (
                  <button
                    key={emailId}
                    onClick={() => onSelectEmail(email)}
                    aria-current={isSelected ? "true" : undefined}
                    style={{
                      position: "absolute",
                      top: rowIndex * ROW_HEIGHT,
                      left: 0,
                      right: 0,
                      height: ROW_HEIGHT,
                    }}
                    className={cn(
                      "w-full px-3 text-left select-none transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:ring-inset",
                      "border-l-2 border-transparent",
                      isSelected ? "bg-background border-l-primary" : "hover:bg-background/60",
                      isFresh && "animate-in fade-in slide-in-from-left-2 duration-200",
                    )}
                  >
                    <div className="flex h-full items-center gap-3">
                      <div
                        className={cn(
                          "flex h-7 w-7 items-center justify-center rounded-full text-[10px] font-medium uppercase shrink-0",
                          avatarColor.bg,
                          avatarColor.text,
                        )}
                      >
                        {initials}
                      </div>
                      <div className="flex-1 min-w-0 space-y-0.5">
                        <div className="flex items-center gap-2">
                          {!isRead && <span className="h-1.5 w-1.5 rounded-full bg-primary shrink-0" />}
                          <p
                            className={cn(
                              "truncate text-sm",
                              isRead ? "text-muted-foreground" : "text-foreground font-medium",
                            )}
                          >
                            {subject}
                          </p>
                        </div>
                        <div className="flex items-center gap-2 text-[11px] text-muted-foreground">
                          <span className="truncate">{from.split("@")[0]}</span>
                          <span className="text-muted-foreground/40">·</span>
                          <span className="flex items-center gap-1 shrink-0">
                            <Clock className="h-2.5 w-2.5" />
                            {formatTimestamp(email.immutable.received_at)}
                          </span>
                          {repeated && <TriangleAlert className="h-3 w-3 text-destructive shrink-0" />}
                          {isReplaying && <RefreshCcw className="h-3 w-3 text-primary animate-spin shrink-0" />}
                          {hasReplayError && <span className="text-destructive">!</span>}
                        </div>
                      </div>
                    </div>
                  </button>
                )
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
