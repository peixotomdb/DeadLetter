"use client"

import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { toast } from "sonner"
import { formatDistanceToNow } from "date-fns"
import { Command as CommandIcon } from "lucide-react"
import { SettingsDialog } from "@/components/settings"
import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandShortcut,
} from "@/components/ui/command"
import {
  getApiBaseUrl,
  fetchEmailRaw,
  fetchEmailMetadata,
  fetchEmails,
  fetchHealth,
  replayEmail,
  runRetentionCleanup,
  deleteAllEmails,
  type CleanupScope,
} from "@/lib/api/client"
import { useSound } from "@/hooks/use-sound"
import type { EmailRecord, HealthResponse, ReplayResult, ServerEvent } from "@/lib/api/types"
import { EmailAppHeader, type HeaderSummary } from "@/components/email/app-header"
import { InboxPanel } from "@/components/email/inbox-panel"
import { EmailDetail } from "@/components/email/email-detail"
import { EmptyState } from "@/components/email/empty-state"
import { formatBytes, formatDuration, formatRetention, formatSseStatus, isSameDay } from "@/lib/format"

const FILTER_OPTIONS = [
  { id: "all" as const, label: "All" },
  { id: "unread" as const, label: "Unread" },
  { id: "read" as const, label: "Read" },
]

type FilterOption = (typeof FILTER_OPTIONS)[number]["id"]

type SortOption = "time" | "sender"

export default function EmailClient() {
  const [emails, setEmails] = useState<EmailRecord[]>([])
  const [selectedEmail, setSelectedEmail] = useState<EmailRecord | null>(null)
  const [selectedEmailDetails, setSelectedEmailDetails] = useState<EmailRecord | null>(null)
  const [rawBody, setRawBody] = useState("")
  const [readIds, setReadIds] = useState<Set<string>>(new Set())
  const [listLoading, setListLoading] = useState(false)
  const [rawLoading, setRawLoading] = useState(false)
  const [listError, setListError] = useState<string | null>(null)
  const [rawError, setRawError] = useState<string | null>(null)
  const [searchQuery, setSearchQuery] = useState("")
  const [filterStatus, setFilterStatus] = useState<FilterOption>("all")
  const [sortBy, setSortBy] = useState<SortOption>("time")
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [health, setHealth] = useState<HealthResponse | null>(null)
  const [healthError, setHealthError] = useState<string | null>(null)
  const [replayLoading, setReplayLoading] = useState(false)
  const [lastReplayResult, setLastReplayResult] = useState<ReplayResult | null>(null)
  const [soundEnabled, setSoundEnabled] = useState(false)
  const [commandOpen, setCommandOpen] = useState(false)
  const [sseStatus, setSseStatus] = useState<"connecting" | "connected" | "reconnecting" | "offline">("connecting")
  const [lastEventDescription, setLastEventDescription] = useState("Listening for events…")
  const [highlightedIds, setHighlightedIds] = useState<Set<string>>(new Set())
  const [replayActiveIds, setReplayActiveIds] = useState<Set<string>>(new Set())
  const [replayErrorIds, setReplayErrorIds] = useState<Set<string>>(new Set())
  const [cleanupLoading, setCleanupLoading] = useState(false)
  const [uptimeSeconds, setUptimeSeconds] = useState<number | null>(null)
  const highlightTimers = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map())
  const errorTimers = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map())
  const uptimeTimerRef = useRef<ReturnType<typeof setInterval> | null>(null)
  const { playTick, playPop, playThud } = useSound(soundEnabled)

  useEffect(() => {
    if (typeof window === "undefined") {
      return
    }
    const stored = window.localStorage.getItem("deadletter:sounds")
    if (stored) {
      setSoundEnabled(stored === "on")
    }
  }, [])

  useEffect(() => {
    if (typeof window === "undefined") {
      return
    }
    window.localStorage.setItem("deadletter:sounds", soundEnabled ? "on" : "off")
  }, [soundEnabled])

  useEffect(() => {
    return () => {
      highlightTimers.current.forEach((timer) => clearTimeout(timer))
      errorTimers.current.forEach((timer) => clearTimeout(timer))
    }
  }, [])

  useEffect(() => {
    if (uptimeTimerRef.current) {
      clearInterval(uptimeTimerRef.current)
      uptimeTimerRef.current = null
    }
    if (typeof health?.uptime_seconds !== "number") {
      setUptimeSeconds(null)
      return
    }
    setUptimeSeconds(health.uptime_seconds)
    uptimeTimerRef.current = setInterval(() => {
      setUptimeSeconds((prev) => (typeof prev === "number" ? prev + 1 : 0))
    }, 1000)
    return () => {
      if (uptimeTimerRef.current) {
        clearInterval(uptimeTimerRef.current)
        uptimeTimerRef.current = null
      }
    }
  }, [health?.uptime_seconds])

  const markHighlight = useCallback((id: string, duration = 4500) => {
    if (!id) {
      return
    }
    setHighlightedIds((prev) => {
      const next = new Set(prev)
      next.add(id)
      return next
    })
    const timers = highlightTimers.current
    const existing = timers.get(id)
    if (existing) {
      clearTimeout(existing)
    }
    const timeout = setTimeout(() => {
      setHighlightedIds((prev) => {
        const next = new Set(prev)
        next.delete(id)
        return next
      })
      timers.delete(id)
    }, duration)
    timers.set(id, timeout)
  }, [])

  const setReplayActivity = useCallback((id: string, active: boolean) => {
    if (!id) {
      return
    }
    setReplayActiveIds((prev) => {
      const next = new Set(prev)
      if (active) {
        next.add(id)
      } else {
        next.delete(id)
      }
      return next
    })
  }, [])

  const flagReplayError = useCallback((id: string, duration = 900) => {
    if (!id) {
      return
    }
    setReplayErrorIds((prev) => {
      const next = new Set(prev)
      next.add(id)
      return next
    })
    const timers = errorTimers.current
    const existing = timers.get(id)
    if (existing) {
      clearTimeout(existing)
    }
    const timeout = setTimeout(() => {
      setReplayErrorIds((prev) => {
        const next = new Set(prev)
        next.delete(id)
        return next
      })
      timers.delete(id)
    }, duration)
    timers.set(id, timeout)
  }, [])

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
  }, [loadEmails, refreshHealth])

  useEffect(() => {
    let aborted = false
    if (!selectedEmail) {
      setSelectedEmailDetails(null)
      return
    }
    const loadDetails = async () => {
      try {
        const detailed = await fetchEmailMetadata(selectedEmail.immutable.id)
        if (!aborted) {
          setSelectedEmailDetails(detailed)
        }
      } catch {
        if (!aborted) {
          setSelectedEmailDetails(null)
        }
      }
    }
    loadDetails()
    return () => {
      aborted = true
    }
  }, [selectedEmail?.immutable.id])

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

  const retentionMinutesRaw =
    health?.retention?.config?.minutes ??
    (health?.retention?.config?.days ? health.retention.config.days * 24 * 60 : undefined)
  const retentionMinutes = retentionMinutesRaw && retentionMinutesRaw > 0 ? retentionMinutesRaw : 3 * 24 * 60
  const retentionText = formatRetention(retentionMinutes)

  const handleServerEvent = useCallback(
    (evt: ServerEvent) => {
      if (!evt || !evt.type) {
        return
      }
      const payload = (evt.payload ?? {}) as Record<string, unknown>
      const id = typeof payload.id === "string" ? payload.id : undefined
      switch (evt.type) {
        case "email.received": {
          const from = typeof payload.from === "string" ? payload.from : "unknown sender"
          if (id) {
            markHighlight(id)
          }
          setLastEventDescription(`New email from ${from}`)
          playTick()
          break
        }
        case "replay.started": {
          if (id) {
            setReplayActivity(id, true)
          }
          setLastEventDescription("Replay running…")
          break
        }
        case "replay.completed": {
          if (id) {
            setReplayActivity(id, false)
            markHighlight(id, 2500)
          }
          setLastEventDescription("Replay completed")
          playPop()
          break
        }
        case "replay.failed": {
          if (id) {
            setReplayActivity(id, false)
            flagReplayError(id)
          }
          const message = typeof payload.error === "string" ? payload.error : "Replay failed"
          setLastEventDescription(message)
          playThud()
          break
        }
        case "retention.cleanup": {
          const deleted = typeof payload.deleted === "number" ? payload.deleted : 0
          const freed = typeof payload.freed_bytes === "number" ? payload.freed_bytes : 0
          const scope =
            typeof payload.scope === "string" && payload.scope.toLowerCase() === "all" ? "all" : "retention"
          const retentionMinutesEvent =
            typeof payload.retention_minutes === "number" ? payload.retention_minutes : undefined
          const policyLabel = formatRetention(retentionMinutesEvent ?? retentionMinutes)
          const baseMessage = deleted
            ? `${scope === "all" ? "Full purge" : "Cleanup"} removed ${deleted} emails (${formatBytes(freed)} freed)`
            : scope === "all"
              ? "Full purge finished — inbox already empty"
              : "Cleanup finished — nothing to delete"
          const description = scope === "all" ? baseMessage : `${baseMessage} · policy ${policyLabel}`
          setLastEventDescription(description)
          if (deleted || freed) {
            toast.success(scope === "all" ? baseMessage : `${baseMessage} (policy ${policyLabel})`)
          } else {
            toast.message(scope === "all" ? baseMessage : `${baseMessage} (policy ${policyLabel})`)
          }
          playPop()
          break
        }
        default: {
          setLastEventDescription(evt.type)
        }
      }
    },
    [flagReplayError, markHighlight, playPop, playThud, playTick, retentionMinutes, setReplayActivity],
  )

  useEffect(() => {
    setSseStatus("connecting")
    const base = getApiBaseUrl()
    const eventsUrl = base ? `${base.replace(/\/$/, "")}/events` : "/events"
    const source = new EventSource(eventsUrl)
    source.onopen = () => {
      setSseStatus("connected")
    }
    source.onmessage = (event) => {
      setSseStatus("connected")
      try {
        const parsed = JSON.parse(event.data) as ServerEvent
        handleServerEvent(parsed)
      } catch {
        // ignore malformed payloads
      }
      loadEmails()
      refreshHealth()
    }
    source.onerror = () => {
      setSseStatus("reconnecting")
      setLastEventDescription("Reconnecting to event stream…")
    }
    return () => {
      source.close()
      setSseStatus("offline")
      setLastEventDescription("Event stream closed")
    }
  }, [handleServerEvent, loadEmails, refreshHealth])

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
  }, [emails, filterStatus, readIds, searchQuery, sortBy])

  const unreadCount = useMemo(() => {
    return emails.reduce((total, email) => (readIds.has(email.immutable.id) ? total : total + 1), 0)
  }, [emails, readIds])
  const readCount = emails.length - unreadCount
  const filterCounts = {
    all: emails.length,
    unread: unreadCount,
    read: readCount,
  }

  const moveSelection = useCallback(
    (delta: number) => {
      if (!filteredEmails.length) {
        return
      }
      const currentIndex = filteredEmails.findIndex((email) => email.immutable.id === selectedEmail?.immutable.id)
      let nextIndex = currentIndex === -1 ? 0 : currentIndex + delta
      if (nextIndex < 0) {
        nextIndex = 0
      }
      if (nextIndex > filteredEmails.length - 1) {
        nextIndex = filteredEmails.length - 1
      }
      setSelectedEmail(filteredEmails[nextIndex])
    },
    [filteredEmails, selectedEmail?.immutable.id],
  )

  const handleReplay = useCallback(async () => {
    if (!selectedEmail) {
      return
    }
    if (!health?.replay?.config.enabled) {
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
  }, [health?.replay?.config.enabled, selectedEmail])

  const handleDownload = useCallback(
    (type: "eml" | "json") => {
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
    },
    [rawBody, selectedEmail],
  )

  const handleRunCleanup = useCallback(
    async (scope: CleanupScope = "retention") => {
      setCleanupLoading(true)
      try {
        const summary = scope === "all" ? await deleteAllEmails() : await runRetentionCleanup()
        const freedLabel = formatBytes(summary.freed_bytes)
        if (summary.count) {
          if (scope === "all") {
            toast.success(`Full purge removed ${summary.count} emails (${freedLabel} freed)`)
          } else {
            toast.success(
              `Cleanup removed ${summary.count} emails (${freedLabel} freed · policy ${retentionText})`,
            )
          }
        } else {
          const idleMessage =
            scope === "all"
              ? "Full purge finished — inbox already empty"
              : `Cleanup completed — nothing to remove (policy ${retentionText})`
          toast.message(idleMessage)
        }
        await Promise.all([loadEmails(), refreshHealth()])
      } catch (error) {
        toast.error(error instanceof Error ? error.message : "Cleanup failed")
      } finally {
        setCleanupLoading(false)
      }
    },
    [loadEmails, refreshHealth, retentionText],
  )

  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null
      const isEditable =
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.isContentEditable ||
          target.closest("input, textarea, [contenteditable='true']"))

      const key = event.key.toLowerCase()
      if ((event.metaKey || event.ctrlKey) && key === "k") {
        event.preventDefault()
        setCommandOpen(true)
        return
      }
      if (event.metaKey || event.ctrlKey || isEditable) {
        return
      }
      if (commandOpen || settingsOpen) {
        if (event.key === "Escape" && commandOpen) {
          event.preventDefault()
          setCommandOpen(false)
        }
        return
      }
      switch (key) {
        case "j":
          event.preventDefault()
          moveSelection(1)
          break
        case "k":
          event.preventDefault()
          moveSelection(-1)
          break
        case "r":
          event.preventDefault()
          void handleReplay()
          break
        case "e":
          event.preventDefault()
          handleDownload(event.shiftKey ? "json" : "eml")
          break
        case "escape":
          event.preventDefault()
          setSelectedEmail(null)
          break
        default:
          break
      }
    }
    window.addEventListener("keydown", handler)
    return () => {
      window.removeEventListener("keydown", handler)
    }
  }, [commandOpen, handleDownload, handleReplay, moveSelection, settingsOpen])

  const emailsToday = useMemo(() => {
    const today = new Date()
    let count = 0
    emails.forEach((email) => {
      const receivedAt = new Date(email.immutable.received_at)
      if (isSameDay(receivedAt, today)) {
        count += 1
      }
    })
    return count
  }, [emails])

  const lastEmailAgo = useMemo(() => {
    if (!emails.length) {
      return "—"
    }
    const first = new Date(emails[0].immutable.received_at)
    if (Number.isNaN(first.getTime())) {
      return "unknown"
    }
    return formatDistanceToNow(first, { addSuffix: true })
  }, [emails])

  const detailEmptyState = useMemo(() => {
    if (selectedEmail) {
      return null
    }
    if (listLoading && !emails.length) {
      return {
        title: "Inbox is booting",
        subtitle: "Hold tight while we wait for the first SMTP delivery.",
      }
    }
    if (!emails.length) {
      return {
        title: "Listening mode",
        subtitle: "Use sendEmail or your app to trigger the first message.",
      }
    }
    return {
      title: "No email selected",
      subtitle: "Use j/k or click an item on the left to inspect it.",
    }
  }, [emails.length, listLoading, selectedEmail])

  const smtpStatus = health?.smtp?.status ?? "unknown"
  const smtpAddr = health?.smtp?.addr ?? ""
  const replayConfig = health?.replay?.config
  const replayEnabled = Boolean(replayConfig?.enabled)
  const replayTargetLabel = replayEnabled ? `${replayConfig?.host}:${replayConfig?.port}` : "Disabled"
  const replayStatusLabel = replayEnabled ? "Enabled" : "Disabled"
  const eventStatusLabel = formatSseStatus(sseStatus)
  const serverUptimeLabel = uptimeSeconds !== null ? formatDuration(uptimeSeconds) : "—"

  const headerSummary: HeaderSummary = {
    smtpStatus,
    smtpAddr,
    replayEnabled,
    replayTargetLabel,
    replayStatusLabel,
    emailsToday,
    lastEmailAgo,
    serverUptimeLabel,
    version: health?.version ?? undefined,
    eventStatusLabel,
    eventStatusVariant: sseStatus === "connected" ? "accent" : sseStatus === "reconnecting" ? "warn" : "default",
    retentionText,
  }

  return (
    <div className="flex flex-col h-screen bg-background">
      <EmailAppHeader
        summary={headerSummary}
        cleanupLoading={cleanupLoading}
        listLoading={listLoading}
        soundEnabled={soundEnabled}
        onToggleSound={() => setSoundEnabled((prev) => !prev)}
        onRunCleanup={(scope) => {
          void handleRunCleanup(scope)
        }}
        onRefresh={loadEmails}
        onOpenSettings={() => {
          setSettingsOpen(true)
          refreshHealth()
        }}
        lastEvent={lastEventDescription}
      />

      <div className="flex flex-1 overflow-hidden">
        <InboxPanel
          emails={emails}
          filteredEmails={filteredEmails}
          searchQuery={searchQuery}
          onSearchChange={setSearchQuery}
          filterStatus={filterStatus}
          onFilterChange={setFilterStatus}
          filterCounts={filterCounts}
          sortBy={sortBy}
          onSortChange={setSortBy}
          listError={listError}
          listLoading={listLoading}
          sseStatus={sseStatus}
          health={health}
          readIds={readIds}
          highlightedIds={highlightedIds}
          replayActiveIds={replayActiveIds}
          replayErrorIds={replayErrorIds}
          selectedEmailId={selectedEmail?.immutable.id}
          onSelectEmail={setSelectedEmail}
        />

        <div className="flex-1 flex flex-col">
          {selectedEmail ? (
            <div className="flex-1 overflow-y-auto">
              <div className="max-w-5xl mx-auto space-y-6 p-6">
               <EmailDetail
                  email={selectedEmailDetails ?? selectedEmail}
                  health={health}
                  rawBody={rawBody}
                  rawLoading={rawLoading}
                  rawError={rawError}
                  replayLoading={replayLoading}
                  onReplay={handleReplay}
                  onDownload={handleDownload}
                  lastReplayResult={lastReplayResult}
                />
              </div>
            </div>
          ) : (
            <EmptyState
              icon={<CommandIcon className="h-8 w-8 text-muted-foreground" />}
              title={detailEmptyState?.title ?? "Nothing selected"}
              subtitle={detailEmptyState?.subtitle ?? "Pick an email to start reading."}
            />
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
        soundEnabled={soundEnabled}
        onToggleSound={setSoundEnabled}
      />

      <CommandDialog open={commandOpen} onOpenChange={setCommandOpen}>
        <CommandInput placeholder="Type a command..." />
        <CommandList>
          <CommandEmpty>No commands found.</CommandEmpty>
          <CommandGroup heading="Inbox">
            <CommandItem
              value="refresh"
              onSelect={() => {
                loadEmails()
                setCommandOpen(false)
              }}
            >
              <span className="mr-2 text-sm">↻</span>
              Refresh inbox
              <CommandShortcut>R</CommandShortcut>
            </CommandItem>
            <CommandItem
              value="replay"
              disabled={!selectedEmail || !health?.replay?.config.enabled}
              onSelect={() => {
                void handleReplay()
                setCommandOpen(false)
              }}
            >
              <span className="mr-2 text-sm">⟳</span>
              Replay selected
              <CommandShortcut>⇧R</CommandShortcut>
            </CommandItem>
            <CommandItem
              value="cleanup"
              onSelect={() => {
                void handleRunCleanup()
                setCommandOpen(false)
              }}
            >
              <span className="mr-2 text-sm">🧹</span>
              Run cleanup
              <CommandShortcut>⇧C</CommandShortcut>
            </CommandItem>
          </CommandGroup>
          <CommandGroup heading="Export">
            <CommandItem
              value="export-eml"
              disabled={!selectedEmail}
              onSelect={() => {
                handleDownload("eml")
                setCommandOpen(false)
              }}
            >
              Export raw (.eml)
              <CommandShortcut>E</CommandShortcut>
            </CommandItem>
            <CommandItem
              value="export-json"
              disabled={!selectedEmail}
              onSelect={() => {
                handleDownload("json")
                setCommandOpen(false)
              }}
            >
              Export metadata (.json)
              <CommandShortcut>⇧E</CommandShortcut>
            </CommandItem>
          </CommandGroup>
          <CommandGroup heading="Preferences">
            <CommandItem
              value="toggle-sound"
              onSelect={() => {
                setSoundEnabled((prev) => !prev)
                setCommandOpen(false)
              }}
            >
              {soundEnabled ? "Mute sounds" : "Enable sounds"}
            </CommandItem>
            <CommandItem
              value="open-settings"
              onSelect={() => {
                setSettingsOpen(true)
                setCommandOpen(false)
              }}
            >
              Open settings
              <CommandShortcut>⌘,</CommandShortcut>
            </CommandItem>
          </CommandGroup>
        </CommandList>
      </CommandDialog>
    </div>
  )
}
