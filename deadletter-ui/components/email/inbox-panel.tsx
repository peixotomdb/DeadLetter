"use client"

import type React from "react"

import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { Inbox, Search, RefreshCcw, TriangleAlert, Clock, ChevronDown, Check, Trash2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Input } from "@/components/ui/input"
import { EmptyState } from "@/components/email/empty-state"
import { cn } from "@/lib/utils"
import type { EmailRecord, HealthResponse } from "@/lib/api/types"
import { formatTimestamp, getSenderInitials } from "@/lib/format"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"

const VIRTUAL_ROW_HEIGHT = 80
const VIRTUAL_OVERSCAN = 6

type FilterOption = "all" | "read" | "unread"
type SortOption = "time" | "sender"

const AVATAR_COLORS = [
  { bg: "bg-gradient-to-br from-rose-500 via-rose-400 to-rose-600 shadow-sm", text: "text-white font-black tracking-tight" },
  { bg: "bg-gradient-to-br from-orange-500 via-amber-400 to-orange-600 shadow-sm", text: "text-white font-black tracking-tight" },
  { bg: "bg-gradient-to-br from-amber-500 via-yellow-400 to-amber-600 shadow-sm", text: "text-white font-black tracking-tight" },
  { bg: "bg-gradient-to-br from-emerald-500 via-emerald-400 to-emerald-600 shadow-sm", text: "text-white font-black tracking-tight" },
  { bg: "bg-gradient-to-br from-teal-500 via-teal-400 to-teal-600 shadow-sm", text: "text-white font-black tracking-tight" },
  { bg: "bg-gradient-to-br from-cyan-500 via-cyan-400 to-cyan-600 shadow-sm", text: "text-white font-black tracking-tight" },
  { bg: "bg-gradient-to-br from-sky-500 via-sky-400 to-sky-600 shadow-sm", text: "text-white font-black tracking-tight" },
  { bg: "bg-gradient-to-br from-blue-500 via-blue-400 to-blue-600 shadow-sm", text: "text-white font-black tracking-tight" },
  { bg: "bg-gradient-to-br from-indigo-500 via-indigo-400 to-indigo-600 shadow-sm", text: "text-white font-black tracking-tight" },
  { bg: "bg-gradient-to-br from-violet-500 via-violet-400 to-violet-600 shadow-sm", text: "text-white font-black tracking-tight" },
  { bg: "bg-gradient-to-br from-purple-500 via-purple-400 to-purple-600 shadow-sm", text: "text-white font-black tracking-tight" },
  { bg: "bg-gradient-to-br from-fuchsia-500 via-fuchsia-400 to-fuchsia-600 shadow-sm", text: "text-white font-black tracking-tight" },
  { bg: "bg-gradient-to-br from-pink-500 via-pink-400 to-pink-600 shadow-sm", text: "text-white font-black tracking-tight" },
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
  const listViewportRef = useRef<HTMLDivElement>(null)
  const [listViewportHeight, setListViewportHeight] = useState(0)
  const [listScrollOffset, setListScrollOffset] = useState(0)

  useEffect(() => {
    const viewport = listViewportRef.current
    if (!viewport || typeof ResizeObserver === "undefined") {
      return
    }
    const observer = new ResizeObserver(() => {
      setListViewportHeight(viewport.clientHeight)
    })
    setListViewportHeight(viewport.clientHeight)
    observer.observe(viewport)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    const totalHeight = filteredEmails.length * VIRTUAL_ROW_HEIGHT
    const maxScroll = Math.max(0, totalHeight - listViewportHeight)
    if (listScrollOffset > maxScroll) {
      const nextOffset = Math.max(0, maxScroll)
      setListScrollOffset(nextOffset)
      if (listViewportRef.current) {
        listViewportRef.current.scrollTop = nextOffset
      }
    }
  }, [filteredEmails.length, listViewportHeight, listScrollOffset])

  const virtualizedList = useMemo(() => {
    const total = filteredEmails.length
    if (total === 0) {
      return { items: [] as EmailRecord[], paddingTop: 0, paddingBottom: 0 }
    }
    const viewportHeight = listViewportHeight || VIRTUAL_ROW_HEIGHT * 6
    const startIndex = Math.max(0, Math.floor(listScrollOffset / VIRTUAL_ROW_HEIGHT) - VIRTUAL_OVERSCAN)
    const visibleCount = Math.ceil(viewportHeight / VIRTUAL_ROW_HEIGHT) + VIRTUAL_OVERSCAN * 2
    const endIndex = Math.min(total, startIndex + visibleCount)
    return {
      items: filteredEmails.slice(startIndex, endIndex),
      paddingTop: startIndex * VIRTUAL_ROW_HEIGHT,
      paddingBottom: Math.max(0, (total - endIndex) * VIRTUAL_ROW_HEIGHT),
    }
  }, [filteredEmails, listScrollOffset, listViewportHeight])

  const handleListScroll = useCallback((event: React.UIEvent<HTMLDivElement>) => {
    setListScrollOffset(event.currentTarget.scrollTop)
  }, [])

  const inboxEmptyState = useMemo(() => {
    if (listLoading && !emails.length) {
      return {
        title: `Listening on ${health?.smtp.addr ?? ":1025"}…`,
        subtitle: "Waiting for the first message to drop.",
      }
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
  }, [emails.length, filteredEmails.length, health?.smtp.addr, listError, listLoading, sseStatus])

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
              className="h-7 w-7"
              onClick={onRefresh}
              aria-label="Refresh inbox"
            >
              <RefreshCcw className={cn("h-3.5 w-3.5", listLoading && "animate-spin")} />
            </Button>
            <Popover>
              <PopoverTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-7 w-7 hover:text-destructive"
                  disabled={cleanupLoading}
                  aria-label="Delete emails"
                >
                  <Trash2 className="h-3.5 w-3.5" />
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
        {inboxEmptyState ? (
          <div className="p-2">
            <EmptyState
              compact
              icon={<Inbox className="h-5 w-5 text-muted-foreground" />}
              title={inboxEmptyState.title}
              subtitle={inboxEmptyState.subtitle}
            />
          </div>
        ) : (
          <div ref={listViewportRef} onScroll={handleListScroll} className="flex-1 overflow-y-auto">
            <div
              className="py-1"
              style={{
                paddingTop: virtualizedList.paddingTop,
                paddingBottom: virtualizedList.paddingBottom,
              }}
            >
              {virtualizedList.items.map((email) => {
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
                    className={cn(
                      "relative w-full px-3 py-2.5 text-left select-none transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:ring-inset",
                      "border-l-2 border-transparent",
                      isSelected ? "bg-background border-l-primary" : "hover:bg-background/60",
                      isFresh && "animate-in fade-in slide-in-from-left-2 duration-200",
                    )}
                  >
                    <div className="flex items-center gap-3">
                      <div
                        className={cn(
                          "flex h-8 w-8 items-center justify-center rounded-full text-[11px] uppercase tracking-tight shrink-0 text-base",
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
