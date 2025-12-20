"use client"

import { type ComponentType, type ReactNode, type UIEvent, useCallback, useEffect, useMemo, useRef, useState } from "react"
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
  Activity,
  Brush,
  Clock,
  Command as CommandIcon,
  Copy,
  Download,
  Filter,
  Inbox,
  Radio,
  RefreshCcw,
  Repeat,
  Search,
  Settings,
  SortAsc,
  Sparkles,
  Timer,
  TriangleAlert,
  User,
  Volume2,
  VolumeX,
} from "lucide-react"
import { cn } from "@/lib/utils"
import { ThemeToggle } from "@/components/theme-toggle"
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
  API_BASE_URL,
  fetchEmailMetadata,
  fetchEmailRaw,
  fetchEmails,
  fetchHealth,
  replayEmail,
  runRetentionCleanup,
} from "@/lib/api/client"
import { useSound } from "@/hooks/use-sound"
import type { EmailRecord, HealthResponse, ReplayResult, ServerEvent } from "@/lib/api/types"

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
  const [soundEnabled, setSoundEnabled] = useState(false)
  const [commandOpen, setCommandOpen] = useState(false)
  const [sseStatus, setSseStatus] = useState<"connecting" | "connected" | "reconnecting" | "offline">("connecting")
  const [lastEventDescription, setLastEventDescription] = useState("Listening for events…")
  const [highlightedIds, setHighlightedIds] = useState<Set<string>>(new Set())
  const [replayActiveIds, setReplayActiveIds] = useState<Set<string>>(new Set())
  const [replayErrorIds, setReplayErrorIds] = useState<Set<string>>(new Set())
  const [replayFailureStats, setReplayFailureStats] = useState<{ date: string; count: number }>({
    date: new Date().toDateString(),
    count: 0,
  })
  const [cleanupLoading, setCleanupLoading] = useState(false)
  const [bodyView, setBodyView] = useState<"html" | "text" | "raw">("raw")
  const listViewportRef = useRef<HTMLDivElement>(null)
  const [listViewportHeight, setListViewportHeight] = useState(0)
  const [listScrollOffset, setListScrollOffset] = useState(0)
  const highlightTimers = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map())
  const errorTimers = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map())
  const { playTick, playPop, playThud } = useSound(soundEnabled)
  const VIRTUAL_ROW_HEIGHT = 156
  const VIRTUAL_OVERSCAN = 6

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

  const bumpReplayFailures = useCallback(() => {
    const today = new Date().toDateString()
    setReplayFailureStats((prev) => {
      if (prev.date !== today) {
        return { date: today, count: 1 }
      }
      return { date: today, count: prev.count + 1 }
    })
  }, [])

  const handleListScroll = useCallback((event: UIEvent<HTMLDivElement>) => {
    setListScrollOffset(event.currentTarget.scrollTop)
  }, [])

  const retentionMinutesRaw =
    health?.retention?.config?.minutes ??
    (health?.retention?.config?.days ? health.retention.config.days * 24 * 60 : undefined)
  const retentionMinutes = retentionMinutesRaw && retentionMinutesRaw > 0 ? retentionMinutesRaw : 3 * 24 * 60
  const retentionText = formatRetention(retentionMinutes)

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
    if (!selectedEmail) {
      return
    }
    if (selectedEmail.parsed?.bodies?.length) {
      return
    }
    let ignore = false
    const loadDetail = async () => {
      try {
        const detail = await fetchEmailMetadata(selectedEmail.immutable.id)
        if (!ignore) {
          setSelectedEmail(detail)
          setEmails((prev) =>
            prev.map((item) => (item.immutable.id === detail.immutable.id ? detail : item)),
          )
        }
      } catch (error) {
        console.warn("Failed to load parsed email", error)
      }
    }
    loadDetail()
    return () => {
      ignore = true
    }
  }, [selectedEmail?.immutable.id])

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
          bumpReplayFailures()
          const message = typeof payload.error === "string" ? payload.error : "Replay failed"
          setLastEventDescription(message)
          playThud()
          break
        }
        case "retention.cleanup": {
          const deleted = typeof payload.deleted === "number" ? payload.deleted : 0
          const freed = typeof payload.freed_bytes === "number" ? payload.freed_bytes : 0
          const retentionMinutesEvent =
            typeof payload.retention_minutes === "number" ? payload.retention_minutes : undefined
          const policyLabel = formatRetention(retentionMinutesEvent ?? retentionMinutes)
          const message = deleted
            ? `Cleanup removed ${deleted} emails (${formatBytes(freed)} freed)`
            : "Cleanup finished — nothing to delete"
          setLastEventDescription(`${message} · policy ${policyLabel}`)
          if (deleted || freed) {
            toast.success(`${message} (policy ${policyLabel})`)
          } else {
            toast.message(`${message} (policy ${policyLabel})`)
          }
          playPop()
          break
        }
        default: {
          setLastEventDescription(evt.type)
        }
      }
    },
    [bumpReplayFailures, flagReplayError, markHighlight, playPop, playThud, playTick, retentionMinutes, setReplayActivity],
  )

  useEffect(() => {
    setSseStatus("connecting")
    const source = new EventSource(`${API_BASE_URL}/events`)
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

  const htmlBody = useMemo(() => {
    if (!selectedEmail?.parsed?.bodies) {
      return undefined
    }
    return selectedEmail.parsed.bodies.find(
      (body) => body.content_type?.toLowerCase().includes("text/html") && !body.error && body.content,
    )
  }, [selectedEmail?.parsed?.bodies])

  const textBody = useMemo(() => {
    if (!selectedEmail?.parsed?.bodies) {
      return undefined
    }
    return selectedEmail.parsed.bodies.find(
      (body) => body.content_type?.toLowerCase().includes("text/plain") && body.content && !body.error,
    )
  }, [selectedEmail?.parsed?.bodies])

  useEffect(() => {
    if (!selectedEmail) {
      setBodyView("raw")
      return
    }
    if (htmlBody) {
      setBodyView("html")
      return
    }
    if (textBody) {
      setBodyView("text")
      return
    }
    setBodyView("raw")
  }, [selectedEmail?.immutable.id, htmlBody, textBody])

  const bodyViewOptions = useMemo(
    () => [
      { id: "html" as const, label: "HTML", available: Boolean(htmlBody) },
      { id: "text" as const, label: "Text", available: Boolean(textBody) },
      { id: "raw" as const, label: "Raw", available: true },
    ],
    [htmlBody, textBody],
  )

  const htmlBodyError = useMemo(() => {
    if (!selectedEmail?.parsed?.bodies) {
      return undefined
    }
    const match = selectedEmail.parsed.bodies.find(
      (body) => body.content_type?.toLowerCase().includes("text/html") && body.error,
    )
    return match?.error
  }, [selectedEmail?.parsed?.bodies])

  const textBodyError = useMemo(() => {
    if (!selectedEmail?.parsed?.bodies) {
      return undefined
    }
    const match = selectedEmail.parsed.bodies.find(
      (body) => body.content_type?.toLowerCase().includes("text/plain") && body.error,
    )
    return match?.error
  }, [selectedEmail?.parsed?.bodies])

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
  }, [filteredEmails.length, listViewportHeight, listScrollOffset, VIRTUAL_ROW_HEIGHT])

  const todaySummary = useMemo(() => {
    const today = new Date()
    let count = 0
    let biggest = 0
    emails.forEach((email) => {
      const receivedAt = new Date(email.immutable.received_at)
      if (isSameDay(receivedAt, today)) {
        count += 1
        if (email.immutable.size_bytes > biggest) {
          biggest = email.immutable.size_bytes
        }
      }
    })
    return { count, biggest }
  }, [emails])

  const emailsToday = todaySummary.count
  const biggestEmailToday = todaySummary.biggest ? formatBytes(todaySummary.biggest) : "0 KB"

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
  }, [health?.replay.config.enabled, selectedEmail])

  const { headers: rawHeaders, body: rawContent } = useMemo(() => splitRawSections(rawBody), [rawBody])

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

  const handleRunCleanup = useCallback(async () => {
    setCleanupLoading(true)
    try {
      const summary = await runRetentionCleanup()
      if (summary.count) {
        toast.success(`Cleanup removed ${summary.count} emails (${formatBytes(summary.freed_bytes)} freed)`)
      } else {
        toast.message("Cleanup completed — nothing to remove")
      }
      await Promise.all([loadEmails(), refreshHealth()])
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Cleanup failed")
    } finally {
      setCleanupLoading(false)
    }
  }, [loadEmails, refreshHealth])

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
          <div className="hidden sm:flex flex-col text-right text-[11px] leading-tight mr-2">
            <span className="text-muted-foreground">Keeping emails for</span>
            <span className="text-foreground font-semibold">{retentionText}</span>
          </div>
          <Button variant="outline" size="sm" onClick={handleRunCleanup} disabled={cleanupLoading}>
            <Brush className="h-4 w-4 mr-2" />
            {cleanupLoading ? "Cleaning…" : "Run cleanup"}
          </Button>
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

      <LiveStatusBar
        smtpAddr={health?.smtp.addr ?? ""}
        smtpStatus={health?.smtp.status ?? "unknown"}
        sseStatus={sseStatus}
        emailsToday={emailsToday}
        lastEvent={lastEventDescription}
        retentionMinutes={retentionMinutes}
        lastEmailAgo={lastEmailAgo}
        biggestEmail={biggestEmailToday}
        replayFailures={replayFailureStats.count}
      />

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

          <div className="flex-1 flex flex-col overflow-hidden">
            {listError && (
              <div className="text-sm text-destructive text-center py-2">Failed to load: {listError}</div>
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
                    const isSelected = selectedEmail?.immutable.id === emailId
                const isRead = readIds.has(emailId)
                const repeated = email.derived.repeated
                const isFresh = highlightedIds.has(emailId)
                const isReplaying = replayActiveIds.has(emailId)
                const hasReplayError = replayErrorIds.has(emailId)
                return (
                  <button
                    key={emailId}
                    onClick={() => setSelectedEmail(email)}
                    className={cn(
                      "w-full text-left p-3 rounded-lg mb-1 transition-colors border",
                      "hover:bg-accent/50",
                      isSelected ? "bg-accent border-transparent" : "border-transparent",
                      repeated && "border-destructive/40",
                      isFresh && "email-glow animate-in fade-in slide-in-from-left-2 duration-200",
                      hasReplayError && "email-error border-destructive/60",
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
                      {isReplaying && <RefreshCcw className="h-3 w-3 text-primary animate-spin flex-shrink-0 mt-1" />}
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
              </div>
            )}
          </div>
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
                        <CopyIconButton value={selectedEmail.immutable.headers?.subject} label="Copy subject" />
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
                        <CopyPill value={selectedEmail.immutable.envelope.from} fallback="unknown" mono />
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="text-muted-foreground">To:</span>
                        <CopyPill
                          value={
                            selectedEmail.immutable.envelope.to?.length
                              ? selectedEmail.immutable.envelope.to.join(", ")
                              : ""
                          }
                          fallback="unknown"
                          mono
                        />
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
                    <div className="flex flex-wrap gap-2">
                      {bodyViewOptions.map((option) => (
                        <Button
                          key={option.id}
                          variant={bodyView === option.id ? "secondary" : "ghost"}
                          size="sm"
                          disabled={!option.available && option.id !== "raw"}
                          onClick={() => setBodyView(option.id)}
                        >
                          {option.label}
                        </Button>
                      ))}
                    </div>
                    <div className="rounded-md border border-border/60 bg-muted/30 p-4 text-sm leading-6 text-foreground">
                      {bodyView === "html" ? (
                        htmlBody ? (
                          <iframe
                            className="w-full rounded-md border border-border/60 bg-card"
                            style={{ minHeight: 400 }}
                            srcDoc={htmlBody.content}
                            sandbox="allow-same-origin"
                          />
                        ) : htmlBodyError ? (
                          <div className="text-sm text-destructive">{htmlBodyError}</div>
                        ) : (
                          <div className="text-sm text-muted-foreground">No HTML body detected.</div>
                        )
                      ) : bodyView === "text" ? (
                        textBody ? (
                          <pre className="whitespace-pre-wrap font-mono text-xs sm:text-sm">{textBody.content}</pre>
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
                        <pre className="whitespace-pre-wrap text-xs sm:text-sm font-mono text-foreground">
                          {rawContent || rawBody}
                        </pre>
                      )}
                    </div>
                    {rawHeaders && (
                      <details className="text-sm space-y-2">
                        <summary className="cursor-pointer text-muted-foreground flex items-center gap-2">
                          Raw headers
                          <CopyIconButton value={rawHeaders} label="Copy raw headers" />
                        </summary>
                        <pre className="mt-2 whitespace-pre-wrap text-xs font-mono text-muted-foreground">
                          {rawHeaders}
                        </pre>
                      </details>
                    )}
                  </Card>
                </div>
              </ScrollArea>
            </>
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
              <RefreshCcw className="mr-2 h-4 w-4" />
              Refresh inbox
              <CommandShortcut>R</CommandShortcut>
            </CommandItem>
            <CommandItem
              value="replay"
              disabled={!selectedEmail || !health?.replay.config.enabled}
              onSelect={() => {
                void handleReplay()
                setCommandOpen(false)
              }}
            >
              <Repeat className="mr-2 h-4 w-4" />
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
              <Brush className="mr-2 h-4 w-4" />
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
              <Download className="mr-2 h-4 w-4" />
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
              <Download className="mr-2 h-4 w-4" />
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
              {soundEnabled ? (
                <VolumeX className="mr-2 h-4 w-4" />
              ) : (
                <Volume2 className="mr-2 h-4 w-4" />
              )}
              {soundEnabled ? "Mute sounds" : "Enable sounds"}
            </CommandItem>
            <CommandItem
              value="open-settings"
              onSelect={() => {
                setSettingsOpen(true)
                setCommandOpen(false)
              }}
            >
              <Settings className="mr-2 h-4 w-4" />
              Open settings
              <CommandShortcut>⌘,</CommandShortcut>
            </CommandItem>
          </CommandGroup>
        </CommandList>
      </CommandDialog>
    </div>
  )
}

type StatusTone = "ok" | "warn" | "muted"

type LiveStatusBarProps = {
  smtpAddr: string
  smtpStatus: string
  sseStatus: "connecting" | "connected" | "reconnecting" | "offline"
  emailsToday: number
  lastEvent: string
  retentionMinutes: number
  lastEmailAgo: string
  biggestEmail: string
  replayFailures: number
}

function LiveStatusBar({
  smtpAddr,
  smtpStatus,
  sseStatus,
  emailsToday,
  lastEvent,
  retentionMinutes,
  lastEmailAgo,
  biggestEmail,
  replayFailures,
}: LiveStatusBarProps) {
  const sseTone: StatusTone =
    sseStatus === "connected" ? "ok" : sseStatus === "reconnecting" ? "warn" : "muted"
  const smtpTone: StatusTone = smtpStatus === "listening" ? "ok" : "warn"
  const todayTone: StatusTone = emailsToday > 0 ? "ok" : "muted"
  const replayTone: StatusTone = replayFailures > 0 ? "warn" : "muted"

  return (
    <div className="h-9 border-b border-border bg-muted/40 px-6 flex items-center gap-3 text-[11px]">
      <StatusChip icon={Inbox} label="SMTP" value={`${smtpStatus} @ ${smtpAddr || "unknown"}`} tone={smtpTone} />
      <StatusChip icon={Radio} label="SSE" value={formatSseStatus(sseStatus)} tone={sseTone} />
      <StatusChip
        icon={Activity}
        label="Today"
        value={`${emailsToday} ${emailsToday === 1 ? "email" : "emails"}`}
        tone={todayTone}
      />
      <StatusChip icon={Timer} label="Keep" value={formatRetention(retentionMinutes)} tone="muted" />
      <StatusChip icon={Clock} label="Last" value={lastEmailAgo} tone="muted" />
      <StatusChip icon={Download} label="Biggest" value={biggestEmail} tone="muted" />
      <StatusChip
        icon={Repeat}
        label="Replays"
        value={`${replayFailures} fail${replayFailures === 1 ? "" : "s"}`}
        tone={replayTone}
      />
      <div className="ml-auto flex items-center gap-2 min-w-0 text-muted-foreground">
        <Sparkles className="h-3.5 w-3.5 flex-shrink-0" />
        <span className="truncate">{lastEvent}</span>
      </div>
    </div>
  )
}

type StatusChipProps = {
  icon: ComponentType<{ className?: string }>
  label: string
  value: string
  tone?: StatusTone
}

function StatusChip({ icon: Icon, label, value, tone = "muted" }: StatusChipProps) {
  const toneClass =
    tone === "ok" ? "text-emerald-500" : tone === "warn" ? "text-amber-500" : "text-muted-foreground"
  return (
    <div className="rounded-full bg-background/70 px-3 py-1 flex items-center gap-2">
      <Icon className={cn("h-3.5 w-3.5", toneClass)} />
      <span className="uppercase tracking-wide text-[10px] text-muted-foreground">{label}</span>
      <span className="text-foreground font-medium text-[11px]">{value}</span>
    </div>
  )
}

type EmptyStateProps = {
  title: string
  subtitle: string
  icon?: ReactNode
  compact?: boolean
}

function EmptyState({ title, subtitle, icon, compact }: EmptyStateProps) {
  return (
    <div
      className={cn(
        "text-muted-foreground flex flex-col items-center text-center",
        compact ? "py-6 px-3 gap-1" : "flex-1 justify-center gap-2 px-6",
      )}
    >
      {icon}
      <p className="text-sm font-semibold text-foreground">{title}</p>
      <p className="text-xs text-muted-foreground max-w-xs">{subtitle}</p>
    </div>
  )
}

type CopyPillProps = {
  value?: string
  fallback?: string
  mono?: boolean
}

function CopyPill({ value, fallback = "unknown", mono }: CopyPillProps) {
  const [copied, setCopied] = useState(false)
  const hasValue = Boolean(value && value.trim())
  const display = hasValue ? value ?? "" : fallback

  const handleCopy = async () => {
    if (!hasValue || !value) {
      return
    }
    try {
      await navigator.clipboard.writeText(value)
      setCopied(true)
      setTimeout(() => setCopied(false), 1200)
    } catch {
      setCopied(false)
    }
  }

  return (
    <button
      type="button"
      onClick={handleCopy}
      disabled={!hasValue}
      className={cn(
        "group inline-flex items-center gap-1 rounded-full border border-border/70 bg-background/80 px-2 py-0.5 text-[11px]",
        "transition-colors disabled:opacity-50 disabled:cursor-not-allowed",
        mono && "font-mono",
      )}
    >
      <span className="truncate max-w-[180px]">{display}</span>
      <Copy className="h-3 w-3 text-muted-foreground group-hover:text-foreground" />
      <span
        className={cn(
          "text-[10px] text-muted-foreground transition-opacity",
          copied ? "opacity-100 text-emerald-500" : "opacity-0 group-hover:opacity-100",
        )}
      >
        {copied ? "copied" : "copy"}
      </span>
    </button>
  )
}

type CopyIconButtonProps = {
  value?: string
  label: string
}

function CopyIconButton({ value, label }: CopyIconButtonProps) {
  const [copied, setCopied] = useState(false)
  const hasValue = Boolean(value && value.trim())
  const handleCopy = async () => {
    if (!hasValue || !value) {
      return
    }
    try {
      await navigator.clipboard.writeText(value)
      setCopied(true)
      setTimeout(() => setCopied(false), 1200)
    } catch {
      setCopied(false)
    }
  }

  return (
    <button
      type="button"
      onClick={handleCopy}
      disabled={!hasValue}
      className="group relative inline-flex h-7 w-7 items-center justify-center rounded-full border border-border/70 text-muted-foreground transition-colors hover:bg-muted disabled:opacity-50 disabled:cursor-not-allowed"
    >
      <Copy className="h-3.5 w-3.5" />
      <span className="sr-only">{label}</span>
      <span
        className={cn(
          "pointer-events-none absolute -bottom-4 text-[10px] text-muted-foreground transition-opacity",
          copied ? "opacity-100 text-emerald-500" : "opacity-0 group-hover:opacity-100",
        )}
      >
        {copied ? "copied" : "copy"}
      </span>
    </button>
  )
}

function formatRetention(minutes?: number) {
  if (!minutes || minutes <= 0) {
    return "—"
  }
  if (minutes >= 1440) {
    const days = minutes / 1440
    if (Number.isInteger(days)) {
      return `${days}d`
    }
    return `${days.toFixed(1)}d`
  }
  if (minutes >= 60) {
    const hours = minutes / 60
    if (Number.isInteger(hours)) {
      return `${hours}h`
    }
    return `${hours.toFixed(1)}h`
  }
  return `${minutes}m`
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

function isSameDay(a: Date, b: Date) {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate()
}

function formatBytes(bytes: number) {
  if (!bytes) {
    return "0 KB"
  }
  const kb = bytes / 1024
  if (kb < 1024) {
    return `${kb.toFixed(1)} KB`
  }
  const mb = kb / 1024
  if (mb < 1024) {
    return `${mb.toFixed(1)} MB`
  }
  const gb = mb / 1024
  return `${gb.toFixed(1)} GB`
}

function formatSseStatus(status: "connecting" | "connected" | "reconnecting" | "offline") {
  switch (status) {
    case "connected":
      return "connected"
    case "reconnecting":
      return "reconnecting…"
    case "offline":
      return "offline"
    default:
      return "connecting…"
  }
}
