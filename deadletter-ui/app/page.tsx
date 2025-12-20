"use client"

import { useCallback, useEffect, useMemo, useState } from "react"
import { toast } from "sonner"
import { formatDistanceToNow } from "date-fns"
import { Card } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { ScrollArea } from "@/components/ui/scroll-area"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Clock, User, Inbox, Settings, RefreshCcw, Search, Filter, SortAsc, Repeat } from "lucide-react"
import { cn } from "@/lib/utils"
import { ThemeToggle } from "@/components/theme-toggle"
import { SettingsDialog } from "@/components/settings"
import { fetchEmailRaw, fetchEmails, fetchHealth, replayEmail } from "@/lib/api/client"
import type { EmailMetadata, HealthResponse, ReplayResult } from "@/lib/api/types"

export default function EmailClient() {
  const [emails, setEmails] = useState<EmailMetadata[]>([])
  const [selectedEmail, setSelectedEmail] = useState<EmailMetadata | null>(null)
  const [rawBody, setRawBody] = useState("")
  const [readIds, setReadIds] = useState<Set<string>>(new Set())
  const [listLoading, setListLoading] = useState(false)
  const [rawLoading, setRawLoading] = useState(false)
  const [listError, setListError] = useState<string | null>(null)
  const [rawError, setRawError] = useState<string | null>(null)
  const [searchQuery, setSearchQuery] = useState("")
  const [filterStatus, setFilterStatus] = useState<"all" | "read" | "unread">("all")
  const [sortBy, setSortBy] = useState<"time" | "sender">("time")
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [health, setHealth] = useState<HealthResponse | null>(null)
  const [healthError, setHealthError] = useState<string | null>(null)
  const [replayLoading, setReplayLoading] = useState(false)
  const [lastReplayResult, setLastReplayResult] = useState<ReplayResult | null>(null)

  const refreshHealth = useCallback(async () => {
    try {
      const data = await fetchHealth()
      setHealth(data)
      setHealthError(null)
    } catch (error) {
      const message = error instanceof Error ? error.message : "failed to load health"
      setHealthError(message)
    }
  }, [])

  useEffect(() => {
    refreshHealth()
  }, [refreshHealth])

  const loadEmails = useCallback(async () => {
    setListLoading(true)
    setListError(null)
    try {
      const list = await fetchEmails()
      setEmails(list)
      setSelectedEmail((current) => {
        if (!list.length) {
          return null
        }
        if (current) {
          const stillExists = list.find((email) => email.id === current.id)
          if (stillExists) {
            return stillExists
          }
        }
        return list[0]
      })
    } catch (error) {
      setEmails([])
      setSelectedEmail(null)
      setListError(error instanceof Error ? error.message : "failed to load emails")
    } finally {
      setListLoading(false)
    }
  }, [])

  useEffect(() => {
    loadEmails()
  }, [loadEmails])

  useEffect(() => {
    if (!selectedEmail) {
      setRawBody("")
      setRawError(null)
      return
    }

    setReadIds((prev) => {
      if (prev.has(selectedEmail.id)) {
        return prev
      }
      const next = new Set(prev)
      next.add(selectedEmail.id)
      return next
    })

    let aborted = false
    const loadRaw = async () => {
      setRawLoading(true)
      setRawError(null)
      try {
        const raw = await fetchEmailRaw(selectedEmail.id)
        if (!aborted) {
          setRawBody(raw)
        }
      } catch (error) {
        if (!aborted) {
          setRawBody("")
          setRawError(error instanceof Error ? error.message : "failed to load raw email")
        }
      } finally {
        if (!aborted) {
          setRawLoading(false)
        }
      }
    }

    loadRaw()
    return () => {
      aborted = true
    }
  }, [selectedEmail?.id])

  const filteredEmails = useMemo(() => {
    const query = searchQuery.trim().toLowerCase()

    const list = emails.filter((email) => {
      const matchesQuery =
        !query ||
        email.from.toLowerCase().includes(query) ||
        email.subject.toLowerCase().includes(query) ||
        (email.to ?? []).some((address) => address.toLowerCase().includes(query))

      const isRead = readIds.has(email.id)
      const matchesFilter =
        filterStatus === "all" || (filterStatus === "read" && isRead) || (filterStatus === "unread" && !isRead)

      return matchesQuery && matchesFilter
    })

    return list.sort((a, b) => {
      if (sortBy === "sender") {
        return (a.from || "").localeCompare(b.from || "")
      }
      const timeA = new Date(a.received_at).getTime()
      const timeB = new Date(b.received_at).getTime()
      return timeB - timeA
    })
  }, [emails, readIds, searchQuery, filterStatus, sortBy])

  const handleReplay = async () => {
    if (!selectedEmail) {
      return
    }
    if (!health?.replay.config.enabled) {
      toast.error("Replay is disabled in the backend settings")
      return
    }

    setReplayLoading(true)
    try {
      const result = await replayEmail(selectedEmail.id)
      setLastReplayResult(result)
      toast.success(`Replayed email to ${result.destination}`)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Replay failed")
    } finally {
      setReplayLoading(false)
    }
  }

  return (
    <div className="flex flex-col h-screen bg-background">
      <div className="h-16 border-b border-border flex items-center justify-between px-6">
        <div className="flex items-center gap-3">
          <div className="text-2xl">📮</div>
          <div className="flex flex-col">
            <h1 className="text-lg font-semibold text-foreground leading-tight">deadLetter</h1>
            <p className="text-[10px] text-muted-foreground leading-tight">email testing for developers</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={loadEmails} disabled={listLoading}>
            <RefreshCcw className="h-4 w-4 mr-2" />
            Refresh
          </Button>
          <ThemeToggle />
          <Button
            variant="ghost"
            size="icon"
            className="h-8 w-8"
            onClick={() => {
              setSettingsOpen(true)
              refreshHealth()
            }}
          >
            <Settings className="h-4 w-4" />
          </Button>
        </div>
      </div>

      <div className="flex flex-1 overflow-hidden">
        <div className="w-96 border-r border-border flex flex-col">
          <div className="px-4 pt-4 pb-3 border-b border-border space-y-3">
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
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search emails..."
                className="pl-8 h-9 text-sm"
              />
            </div>

            <div className="flex items-center gap-2">
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="outline" size="sm" className="h-8 text-xs flex-1 bg-transparent">
                    <Filter className="h-3 w-3 mr-1.5" />
                    {filterStatus === "all" ? "All" : filterStatus === "read" ? "Read" : "Unread"}
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start">
                  <DropdownMenuLabel>Filter</DropdownMenuLabel>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onClick={() => setFilterStatus("all")}>All emails</DropdownMenuItem>
                  <DropdownMenuItem onClick={() => setFilterStatus("unread")}>Unread only</DropdownMenuItem>
                  <DropdownMenuItem onClick={() => setFilterStatus("read")}>Read only</DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>

              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="outline" size="sm" className="h-8 text-xs flex-1 bg-transparent">
                    <SortAsc className="h-3 w-3 mr-1.5" />
                    {sortBy === "time" ? "Time" : "Sender"}
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuLabel>Sort by</DropdownMenuLabel>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onClick={() => setSortBy("time")}>Time received</DropdownMenuItem>
                  <DropdownMenuItem onClick={() => setSortBy("sender")}>Sender</DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          </div>

          <ScrollArea className="flex-1 h-full">
            <div className="p-2">
              {listLoading && !emails.length && (
                <div className="text-sm text-muted-foreground text-center py-8">Loading emails…</div>
              )}
              {listError && (
                <div className="text-sm text-destructive text-center py-2">Failed to load: {listError}</div>
              )}
              {!listLoading && filteredEmails.length === 0 && (
                <div className="text-sm text-muted-foreground text-center py-8">No emails found.</div>
              )}
              {filteredEmails.map((email) => {
                const isSelected = selectedEmail?.id === email.id
                const isRead = readIds.has(email.id)
                return (
                  <button
                    key={email.id}
                    onClick={() => setSelectedEmail(email)}
                    className={cn(
                      "w-full text-left p-3 rounded-lg mb-1 transition-colors",
                      "hover:bg-accent/50",
                      isSelected ? "bg-accent" : "",
                    )}
                  >
                    <div className="flex items-start gap-2 mb-1">
                      <User className="h-3.5 w-3.5 text-muted-foreground mt-0.5 flex-shrink-0" />
                      <div className="flex-1 min-w-0">
                        <p
                          className={cn(
                            "text-sm truncate",
                            isRead ? "text-muted-foreground font-medium" : "text-foreground font-semibold",
                          )}
                        >
                          {email.from || "unknown"}
                        </p>
                      </div>
                      {!isRead && <span className="h-2 w-2 rounded-full bg-primary flex-shrink-0 mt-1.5" />}
                    </div>
                    <p
                      className={cn(
                        "text-sm mb-1 truncate",
                        isRead ? "text-muted-foreground" : "text-foreground font-medium",
                      )}
                    >
                      {email.subject || "(no subject)"}
                    </p>
                    <p className="text-xs text-muted-foreground truncate mb-2">
                      {email.to?.length ? email.to.join(", ") : "No recipients"}
                    </p>
                    <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                      <Clock className="h-3 w-3" />
                      <span>{formatTimestamp(email.received_at)}</span>
                    </div>
                  </button>
                )
              })}
            </div>
          </ScrollArea>
        </div>

        <div className="flex-1 flex flex-col">
          {selectedEmail ? (
            <>
              <div className="p-6 border-b border-border">
                <div className="flex items-start gap-4">
                  <div className="flex-1">
                    <div className="flex items-center justify-between mb-3">
                      <h2 className="text-2xl font-semibold text-foreground text-balance">
                        {selectedEmail.subject || "(no subject)"}
                      </h2>
                      <div className="flex items-center gap-2">
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={handleReplay}
                          disabled={replayLoading || !health?.replay.config.enabled}
                        >
                          <Repeat className="h-4 w-4 mr-2" />
                          Replay
                        </Button>
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-4 text-sm">
                      <div className="flex items-center gap-2">
                        <span className="text-muted-foreground">From:</span>
                        <code className="px-2 py-0.5 bg-muted rounded text-foreground font-mono text-xs">
                          {selectedEmail.from || "unknown"}
                        </code>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="text-muted-foreground">To:</span>
                        <code className="px-2 py-0.5 bg-muted rounded text-foreground font-mono text-xs">
                          {selectedEmail.to?.length ? selectedEmail.to.join(", ") : "unknown"}
                        </code>
                      </div>
                      <div className="flex items-center gap-2 ml-auto">
                        <Clock className="h-3.5 w-3.5 text-muted-foreground" />
                        <span className="text-muted-foreground">{formatTimestamp(selectedEmail.received_at)}</span>
                      </div>
                    </div>
                    {lastReplayResult && lastReplayResult.id === selectedEmail.id && (
                      <div className="mt-3 text-xs text-muted-foreground">
                        Last replay: {lastReplayResult.success ? "success" : "failed"} to {lastReplayResult.destination}
                      </div>
                    )}
                    {replayLoading && (
                      <div className="mt-3 text-xs text-muted-foreground">Replaying…</div>
                    )}
                  </div>
                </div>
              </div>

              <ScrollArea className="flex-1">
                <div className="p-6">
                  <Card className="p-6">
                    {rawLoading ? (
                      <div className="text-sm text-muted-foreground">Loading raw message…</div>
                    ) : rawError ? (
                      <div className="text-sm text-destructive">Failed to load raw email: {rawError}</div>
                    ) : (
                      <pre className="whitespace-pre-wrap text-sm font-mono text-foreground">{rawBody}</pre>
                    )}
                  </Card>
                </div>
              </ScrollArea>
            </>
          ) : (
            <div className="flex-1 flex items-center justify-center text-muted-foreground text-sm">
              {listLoading ? "Waiting for emails…" : "No email selected."}
            </div>
          )}
        </div>
      </div>

      <SettingsDialog
        open={settingsOpen}
        onOpenChange={setSettingsOpen}
        health={health}
        healthError={healthError}
        onRefreshHealth={refreshHealth}
        emailCount={emails.length}
      />
    </div>
  )
}

function formatTimestamp(value?: string) {
  if (!value) {
    return "unknown"
  }
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) {
    return value
  }
  return formatDistanceToNow(date, { addSuffix: true })
}
