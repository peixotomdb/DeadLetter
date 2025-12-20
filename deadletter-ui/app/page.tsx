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
import {
  Clock,
  User,
  Inbox,
  Settings,
  RefreshCcw,
  Search,
  Filter,
  SortAsc,
  Repeat,
  Download,
  TriangleAlert,
} from "lucide-react"
import { cn } from "@/lib/utils"
import { ThemeToggle } from "@/components/theme-toggle"
import { SettingsDialog } from "@/components/settings"
import { API_BASE_URL, fetchEmailRaw, fetchEmails, fetchHealth, replayEmail } from "@/lib/api/client"
import type { EmailRecord, HealthResponse, ReplayResult } from "@/lib/api/types"

export default function EmailClient() {
  const [emails, setEmails] = useState<EmailRecord[]>([])
  const [selectedEmail, setSelectedEmail] = useState<EmailRecord | null>(null)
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
          const stillExists = list.find((email) => email.immutable.id === current.immutable.id)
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
    refreshHealth()
    loadEmails()
  }, [loadEmails])

  useEffect(() => {
    const source = new EventSource(`${API_BASE_URL}/events`)
    source.onmessage = () => {
      loadEmails()
      refreshHealth()
    }
    source.onerror = () => {
      source.close()
    }
    return () => {
      source.close()
    }
  }, [loadEmails, refreshHealth])

  useEffect(() => {
    if (!selectedEmail) {
      setRawBody("")
      setRawError(null)
      return
    }

    setReadIds((prev) => {
      const emailId = selectedEmail.immutable.id
      if (prev.has(emailId)) {
        return prev
      }
      const next = new Set(prev)
      next.add(emailId)
      return next
    })

    let aborted = false
    const loadRaw = async () => {
      setRawLoading(true)
      setRawError(null)
      try {
        const raw = await fetchEmailRaw(selectedEmail.immutable.id)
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
  }, [selectedEmail?.immutable.id])

  const filteredEmails = useMemo(() => {
    const query = searchQuery.trim().toLowerCase()

    const list = emails.filter((email) => {
      const from = email.immutable.envelope.from || ""
      const subject = email.immutable.headers?.subject || ""
      const recipients = email.immutable.envelope.to || []
      const matchesQuery =
        !query ||
        from.toLowerCase().includes(query) ||
        subject.toLowerCase().includes(query) ||
        recipients.some((address) => address.toLowerCase().includes(query))

      const isRead = readIds.has(email.immutable.id)
      const matchesFilter =
        filterStatus === "all" || (filterStatus === "read" && isRead) || (filterStatus === "unread" && !isRead)

      return matchesQuery && matchesFilter
    })

    return list.sort((a, b) => {
      if (sortBy === "sender") {
        const fromA = a.immutable.envelope.from || ""
        const fromB = b.immutable.envelope.from || ""
        return fromA.localeCompare(fromB)
      }
      const timeA = new Date(a.immutable.received_at).getTime()
      const timeB = new Date(b.immutable.received_at).getTime()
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
      const result = await replayEmail(selectedEmail.immutable.id)
      setLastReplayResult(result)
      toast.success(`Replayed email to ${result.destination}`)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Replay failed")
    } finally {
      setReplayLoading(false)
    }
  }

  const { headers: rawHeaders, body: rawContent } = useMemo(() => splitRawSections(rawBody), [rawBody])

  const handleDownload = (type: "eml" | "json") => {
    if (!selectedEmail) return

    if (type === "eml") {
      const blob = new Blob([rawBody], { type: "message/rfc822" })
      const url = URL.createObjectURL(blob)
      const a = document.createElement("a")
      a.href = url
      a.download = `${selectedEmail.immutable.id}.eml`
      a.click()
      URL.revokeObjectURL(url)
      return
    }

    const json = JSON.stringify(selectedEmail, null, 2)
    const blob = new Blob([json], { type: "application/json" })
    const url = URL.createObjectURL(blob)
    const a = document.createElement("a")
    a.href = url
    a.download = `${selectedEmail.immutable.id}.json`
    a.click()
    URL.revokeObjectURL(url)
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
          <div className="px-4 pt-4 pb-3 border-b border-border space-y-3 shrink-0">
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

          <ScrollArea className="flex-1 overflow-y-auto">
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
                const emailId = email.immutable.id
                const from = email.immutable.envelope.from || "unknown"
                const subject = email.immutable.headers?.subject || "(no subject)"
                const recipients = email.immutable.envelope.to || []
                const isSelected = selectedEmail?.immutable.id === emailId
                const isRead = readIds.has(emailId)
                const repeated = email.derived.repeated
                return (
                  <button
                    key={emailId}
                    onClick={() => setSelectedEmail(email)}
                    className={cn(
                      "w-full text-left p-3 rounded-lg mb-1 transition-colors border",
                      "hover:bg-accent/50",
                      isSelected ? "bg-accent border-transparent" : "border-transparent",
                      repeated && "border-destructive/40",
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
                          {from}
                        </p>
                      </div>
                      {!isRead && <span className="h-2 w-2 rounded-full bg-primary flex-shrink-0 mt-1.5" />}
                    </div>
                    <div className="flex items-center gap-2 mb-1">
                      <p
                        className={cn(
                          "text-sm truncate",
                          isRead ? "text-muted-foreground" : "text-foreground font-medium",
                        )}
                      >
                        {subject}
                      </p>
                      {repeated && (
                        <Badge className="text-[10px] flex items-center gap-1" variant="destructive">
                          <TriangleAlert className="h-3 w-3" />
                          Possible duplicate
                        </Badge>
                      )}
                    </div>
                    <p className="text-xs text-muted-foreground truncate mb-2">
                      {recipients.length ? recipients.join(", ") : "No recipients"}
                    </p>
                    <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                      <Clock className="h-3 w-3" />
                      <span>{formatTimestamp(email.immutable.received_at)}</span>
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
                      <div className="flex items-center gap-3">
                        <h2 className="text-2xl font-semibold text-foreground text-balance">
                          {selectedEmail.immutable.headers?.subject || "(no subject)"}
                        </h2>
                        {selectedEmail.derived.repeated && (
                          <Badge variant="destructive" className="flex items-center gap-1">
                            <TriangleAlert className="h-3 w-3" />
                            Possible duplicate
                          </Badge>
                        )}
                      </div>
                      <div className="flex items-center gap-2">
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button variant="outline" size="sm">
                              <Download className="h-4 w-4 mr-2" />
                              Export
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end">
                            <DropdownMenuLabel>Download</DropdownMenuLabel>
                            <DropdownMenuSeparator />
                            <DropdownMenuItem onClick={() => handleDownload("eml")}>Raw .eml</DropdownMenuItem>
                            <DropdownMenuItem onClick={() => handleDownload("json")}>Metadata .json</DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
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
                          {selectedEmail.immutable.envelope.from || "unknown"}
                        </code>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="text-muted-foreground">To:</span>
                        <code className="px-2 py-0.5 bg-muted rounded text-foreground font-mono text-xs">
                          {selectedEmail.immutable.envelope.to?.length
                            ? selectedEmail.immutable.envelope.to.join(", ")
                            : "unknown"}
                        </code>
                      </div>
                      <div className="flex items-center gap-2 ml-auto">
                        <Clock className="h-3.5 w-3.5 text-muted-foreground" />
                        <span className="text-muted-foreground">{formatTimestamp(selectedEmail.immutable.received_at)}</span>
                      </div>
                    </div>
                    {selectedEmail.derived.repeated && (
                      <div className="mt-2 text-xs text-destructive flex items-center gap-1">
                        <TriangleAlert className="h-3 w-3" />
                        Seen multiple times in a short window.
                      </div>
                    )}
                    {lastReplayResult && lastReplayResult.id === selectedEmail.immutable.id && (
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
                  <Card className="p-6 space-y-4">
                    {rawHeaders && (
                      <details className="text-sm">
                        <summary className="cursor-pointer text-muted-foreground">Raw headers</summary>
                        <pre className="mt-2 whitespace-pre-wrap text-xs font-mono text-muted-foreground">
                          {rawHeaders}
                        </pre>
                      </details>
                    )}
                    {rawLoading ? (
                      <div className="text-sm text-muted-foreground">Loading raw message…</div>
                    ) : rawError ? (
                      <div className="text-sm text-destructive">Failed to load raw email: {rawError}</div>
                    ) : (
                      <pre className="whitespace-pre-wrap text-sm font-mono text-foreground">{rawContent || rawBody}</pre>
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

function splitRawSections(raw: string) {
  if (!raw) {
    return { headers: "", body: "" }
  }

  const normalized = raw.replace(/\r\n/g, "\n")
  const separator = "\n\n"
  const index = normalized.indexOf(separator)
  if (index === -1) {
    return { headers: "", body: raw }
  }

  return {
    headers: normalized.slice(0, index),
    body: normalized.slice(index + separator.length).replace(/\n/g, "\n"),
  }
}
