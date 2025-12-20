"use client"

import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { Inbox, Search, Filter, SortAsc, RefreshCcw, TriangleAlert, User, Clock, Download } from "lucide-react"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Input } from "@/components/ui/input"
import { EmptyState } from "@/components/email/empty-state"
import { cn } from "@/lib/utils"
import type { EmailRecord, HealthResponse } from "@/lib/api/types"
import { formatTimestamp, formatBytes, getSenderInitials } from "@/lib/format"

const VIRTUAL_ROW_HEIGHT = 156
const VIRTUAL_OVERSCAN = 6

type FilterOption = "all" | "read" | "unread"
type SortOption = "time" | "sender"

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

  return (
    <div className="w-96 border-r border-border flex flex-col">
      <div className="px-4 pt-4 pb-3 border-b border-border space-y-4 shrink-0">
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <Inbox className="h-4 w-4" />
          <span className="font-medium text-foreground">Inbox</span>
          <Badge variant="secondary" className="ml-auto">
            {filteredEmails.length}
          </Badge>
        </div>

        <div className="relative">
          <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
          <Input
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Search emails..."
            className="pl-8 pr-8 h-9 text-sm"
          />
          {searchQuery && (
            <button
              type="button"
              className="absolute right-2.5 top-2.5 text-muted-foreground hover:text-foreground"
              onClick={() => onSearchChange("")}
              aria-label="Clear search"
            >
              ×
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" size="sm" className="h-8 px-3 text-xs">
                <Filter className="h-3 w-3 mr-1.5" />
                {filterStatusLabel(filterStatus)}
                <Badge variant="secondary" className="ml-2">
                  {filterCounts[filterStatus]}
                </Badge>
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="min-w-[200px]">
              <DropdownMenuLabel>Show</DropdownMenuLabel>
              <DropdownMenuSeparator />
              {(["all", "unread", "read"] as FilterOption[]).map((option) => (
                <DropdownMenuItem
                  key={option}
                  onClick={() => onFilterChange(option)}
                  className="flex items-center justify-between text-sm"
                >
                  <span>{filterStatusLabel(option)}</span>
                  <span className="text-[11px] text-muted-foreground">{filterCounts[option]}</span>
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" size="sm" className="h-8 px-3 text-xs">
                <SortAsc className="h-3 w-3 mr-1.5" />
                Sort: {sortBy === "time" ? "Newest" : "Sender A→Z"}
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuLabel>Sort by</DropdownMenuLabel>
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={() => onSortChange("time")}>Newest first</DropdownMenuItem>
              <DropdownMenuItem onClick={() => onSortChange("sender")}>Sender A→Z</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      <div className="flex-1 flex flex-col overflow-hidden">
        {listError && <div className="text-sm text-destructive text-center py-2">Failed to load: {listError}</div>}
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
              className="p-2"
              style={{
                paddingTop: virtualizedList.paddingTop,
                paddingBottom: virtualizedList.paddingBottom,
              }}
            >
              {virtualizedList.items.map((email) => {
                const emailId = email.immutable.id
                const from = email.immutable.envelope.from || "unknown"
                const subject = email.immutable.headers?.subject || "(no subject)"
                const recipients = email.immutable.envelope.to || []
                const isSelected = selectedEmailId === emailId
                const isRead = readIds.has(emailId)
                const repeated = email.derived.repeated
                const isFresh = highlightedIds.has(emailId)
                const isReplaying = replayActiveIds.has(emailId)
                const hasReplayError = replayErrorIds.has(emailId)
                const initials = getSenderInitials(from)
                const recipientsLabel = recipients.length ? recipients.join(", ") : "No recipients"
                const emailSize = formatBytes(email.immutable.size_bytes)

                return (
                  <button
                    key={emailId}
                    onClick={() => onSelectEmail(email)}
                    aria-current={isSelected ? "true" : undefined}
                    className={cn(
                      "relative group mb-2 w-full rounded-xl border px-3 py-3 text-left transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60",
                      isSelected
                        ? "border-primary/70 bg-primary/10 shadow-sm ring-2 ring-primary/50"
                        : "border-border/40 bg-background/70 hover:border-border/70 hover:bg-muted/40",
                      repeated && "border-destructive/40",
                      isFresh && "email-glow animate-in fade-in slide-in-from-left-2 duration-200",
                      hasReplayError && "email-error border-destructive/60",
                    )}
                  >
                    {isSelected && (
                      <span
                        aria-hidden="true"
                        className="absolute left-0 top-1/2 -translate-y-1/2 h-16 w-1 rounded-full bg-primary"
                      />
                    )}
                    <div className="flex items-start gap-3">
                      <div
                        className={cn(
                          "flex h-10 w-10 items-center justify-center rounded-full bg-muted text-xs font-semibold uppercase text-foreground/80",
                          isFresh && "ring-2 ring-accent/60",
                          isSelected && "ring-2 ring-primary/50",
                        )}
                      >
                        {initials}
                      </div>
                      <div className="flex-1 min-w-0 space-y-2">
                        <div className="flex min-w-0 flex-wrap items-center gap-2">
                          <p
                            className={cn(
                              "flex-1 truncate text-sm",
                              isRead ? "text-muted-foreground font-medium" : "text-foreground font-semibold",
                            )}
                          >
                            {subject}
                          </p>
                          {!isRead && (
                            <span className="rounded-full bg-primary/10 px-2 py-0.5 text-[10px] font-semibold uppercase text-primary">
                              New
                            </span>
                          )}
                          {isReplaying && <RefreshCcw className="h-3.5 w-3.5 text-primary animate-spin" />}
                        </div>
                        <div className="flex min-w-0 flex-wrap items-center gap-1 text-xs text-muted-foreground">
                          <User className="h-3 w-3 flex-shrink-0" />
                          <span className="truncate">{from}</span>
                          <span className="text-muted-foreground/50">→</span>
                          <span className="truncate">{recipientsLabel}</span>
                        </div>
                        <div className="flex flex-wrap items-center gap-3 text-[11px] text-muted-foreground">
                          <span className="flex items-center gap-1">
                            <Clock className="h-3 w-3" />
                            {formatTimestamp(email.immutable.received_at)}
                          </span>
                          <span className="flex items-center gap-1">
                            <Download className="h-3 w-3" />
                            {emailSize}
                          </span>
                          {repeated && (
                            <span className="inline-flex items-center gap-1 rounded-full border border-destructive/40 bg-destructive/5 px-2 py-0.5 text-[10px] font-medium text-destructive">
                              <TriangleAlert className="h-3 w-3" />
                              Duplicate
                            </span>
                          )}
                          {hasReplayError && (
                            <span className="text-[10px] font-semibold text-destructive">Replay failed</span>
                          )}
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

function filterStatusLabel(value: FilterOption) {
  switch (value) {
    case "read":
      return "Read"
    case "unread":
      return "Unread"
    default:
      return "All"
  }
}
