"use client"

import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { toast } from "sonner"
import { formatDistanceToNow } from "date-fns"
import {
  Activity,
  ArrowRight,
  CheckCircle2,
  ChevronRight,
  Clock,
  Code2,
  Copy,
  Eye,
  EyeOff,
  Filter,
  Globe,
  Inbox,
  Layers,
  Network,
  Play,
  RefreshCcw,
  Search,
  Send,
  Settings2,
  ShieldCheck,
  ShieldX,
  ShieldQuestion,
  Trash2,
  TriangleAlert,
  Wifi,
  WifiOff,
  XCircle,
  Zap,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Input } from "@/components/ui/input"
import { Card } from "@/components/ui/card"
import { Switch } from "@/components/ui/switch"
import { Label } from "@/components/ui/label"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { cn } from "@/lib/utils"
import {
  cleanupWebhooks,
  fetchWebhook,
  fetchWebhookConfig,
  fetchWebhooks,
  replayWebhook,
  updateWebhookConfig,
} from "@/lib/api/webhook-client"
import type { WebhookConfig, WebhookRequest } from "@/lib/api/webhook-types"
import type { ServerEvent } from "@/lib/api/types"
import { getApiBaseUrl } from "@/lib/api/client"

const HTTP_METHODS = ["ALL", "GET", "POST", "PUT", "PATCH", "DELETE"] as const
type MethodFilter = (typeof HTTP_METHODS)[number]

const METHOD_COLORS: Record<string, { bg: string; text: string; border: string; ring: string }> = {
  GET: {
    bg: "bg-emerald-500/10",
    text: "text-emerald-600 dark:text-emerald-400",
    border: "border-emerald-500/30",
    ring: "ring-emerald-500/20",
  },
  POST: {
    bg: "bg-blue-500/10",
    text: "text-blue-600 dark:text-blue-400",
    border: "border-blue-500/30",
    ring: "ring-blue-500/20",
  },
  PUT: {
    bg: "bg-amber-500/10",
    text: "text-amber-600 dark:text-amber-400",
    border: "border-amber-500/30",
    ring: "ring-amber-500/20",
  },
  PATCH: {
    bg: "bg-violet-500/10",
    text: "text-violet-600 dark:text-violet-400",
    border: "border-violet-500/30",
    ring: "ring-violet-500/20",
  },
  DELETE: {
    bg: "bg-rose-500/10",
    text: "text-rose-600 dark:text-rose-400",
    border: "border-rose-500/30",
    ring: "ring-rose-500/20",
  },
}

function getMethodStyle(method: string) {
  return (
    METHOD_COLORS[method.toUpperCase()] ?? {
      bg: "bg-slate-500/10",
      text: "text-slate-600 dark:text-slate-400",
      border: "border-slate-500/30",
      ring: "ring-slate-500/20",
    }
  )
}

function formatBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
}

function tryFormatJSON(body: string): { formatted: string; isJSON: boolean } {
  if (!body) return { formatted: "", isJSON: false }
  try {
    const parsed = JSON.parse(body)
    return { formatted: JSON.stringify(parsed, null, 2), isJSON: true }
  } catch {
    return { formatted: body, isJSON: false }
  }
}

export default function WebhooksPage() {
  const [requests, setRequests] = useState<WebhookRequest[]>([])
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [selectedDetail, setSelectedDetail] = useState<WebhookRequest | null>(null)
  const [searchQuery, setSearchQuery] = useState("")
  const [methodFilter, setMethodFilter] = useState<MethodFilter>("ALL")
  const [config, setConfig] = useState<WebhookConfig | null>(null)
  const [configOpen, setConfigOpen] = useState(false)
  const [replayOpen, setReplayOpen] = useState(false)
  const [replayUrl, setReplayUrl] = useState("")
  const [replayLoading, setReplayLoading] = useState(false)
  const [highlightedIds, setHighlightedIds] = useState<Set<string>>(new Set())
  const [sseStatus, setSseStatus] = useState<"connecting" | "connected" | "offline">("connecting")
  const [bodyView, setBodyView] = useState<"pretty" | "raw">("pretty")
  const [loading, setLoading] = useState(false)
  const highlightTimers = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map())

  const apiBase = getApiBaseUrl()

  const loadRequests = useCallback(async () => {
    setLoading(true)
    try {
      const items = await fetchWebhooks()
      setRequests(items)
      setSelectedId((current) => {
        if (current && items.find((r) => r.id === current)) return current
        return items[0]?.id ?? null
      })
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "failed to load webhooks")
    } finally {
      setLoading(false)
    }
  }, [])

  const loadConfig = useCallback(async () => {
    try {
      const data = await fetchWebhookConfig()
      setConfig(data.config)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "failed to load config")
    }
  }, [])

  useEffect(() => {
    void loadRequests()
    void loadConfig()
  }, [loadRequests, loadConfig])

  useEffect(() => {
    if (!selectedId) {
      setSelectedDetail(null)
      return
    }
    let aborted = false
    fetchWebhook(selectedId)
      .then((req) => {
        if (!aborted) setSelectedDetail(req)
      })
      .catch(() => {
        if (!aborted) setSelectedDetail(null)
      })
    return () => {
      aborted = true
    }
  }, [selectedId])

  // SSE for live webhook events
  useEffect(() => {
    setSseStatus("connecting")
    const url = `${apiBase.replace(/\/$/, "")}/webhook/events`
    const source = new EventSource(url)

    source.onopen = () => setSseStatus("connected")
    source.onmessage = (event) => {
      setSseStatus("connected")
      try {
        const evt = JSON.parse(event.data) as ServerEvent
        if (evt.type === "webhook.received") {
          const id = (evt.payload?.id as string | undefined) ?? ""
          if (id) {
            setHighlightedIds((prev) => {
              const next = new Set(prev)
              next.add(id)
              return next
            })
            const existing = highlightTimers.current.get(id)
            if (existing) clearTimeout(existing)
            const timer = setTimeout(() => {
              setHighlightedIds((prev) => {
                const next = new Set(prev)
                next.delete(id)
                return next
              })
              highlightTimers.current.delete(id)
            }, 3000)
            highlightTimers.current.set(id, timer)
          }
          void loadRequests()
        }
        if (evt.type === "webhook.cleanup") {
          void loadRequests()
        }
      } catch {
        // ignore
      }
    }
    source.onerror = () => setSseStatus("offline")

    return () => {
      source.close()
    }
  }, [apiBase, loadRequests])

  const filteredRequests = useMemo(() => {
    const query = searchQuery.trim().toLowerCase()
    return requests.filter((req) => {
      if (methodFilter !== "ALL" && req.method !== methodFilter) return false
      if (!query) return true
      return (
        req.path.toLowerCase().includes(query) ||
        req.method.toLowerCase().includes(query) ||
        req.remote_addr.toLowerCase().includes(query) ||
        req.body.toLowerCase().includes(query)
      )
    })
  }, [requests, methodFilter, searchQuery])

  const methodCounts = useMemo(() => {
    const counts: Record<string, number> = { ALL: requests.length }
    for (const req of requests) {
      counts[req.method] = (counts[req.method] ?? 0) + 1
    }
    return counts
  }, [requests])

  const totalBytes = useMemo(
    () => requests.reduce((sum, req) => sum + req.body_size_bytes, 0),
    [requests],
  )

  const handleReplay = useCallback(async () => {
    if (!selectedDetail) return
    if (!replayUrl.trim()) {
      toast.error("Provide a target URL to replay")
      return
    }
    setReplayLoading(true)
    try {
      const result = await replayWebhook(selectedDetail.id, replayUrl.trim())
      if (result.success) {
        toast.success(`Replayed → HTTP ${result.status_code} (${result.duration_ms}ms)`)
      } else {
        toast.error(`Replay failed: ${result.message}`)
      }
      setReplayOpen(false)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "replay failed")
    } finally {
      setReplayLoading(false)
    }
  }, [replayUrl, selectedDetail])

  const handleCleanup = useCallback(async () => {
    if (!confirm("Delete all captured webhooks?")) return
    try {
      const result = await cleanupWebhooks()
      toast.success(`Deleted ${result.deleted} webhooks`)
      await loadRequests()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "cleanup failed")
    }
  }, [loadRequests])

  const handleSaveConfig = useCallback(
    async (newConfig: WebhookConfig) => {
      try {
        const updated = await updateWebhookConfig(newConfig)
        setConfig(updated)
        toast.success("Webhook config saved")
        setConfigOpen(false)
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "save failed")
      }
    },
    [],
  )

  const copyToClipboard = useCallback(async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text)
      toast.success(`${label} copied`)
    } catch {
      toast.error("Copy failed")
    }
  }, [])

  const captureUrl = `${apiBase}/webhooks/your/path/here`

  return (
    <div className="flex flex-col flex-1 overflow-hidden bg-background">
      {/* Header */}
      <div className="shrink-0 border-b border-border bg-background/95 backdrop-blur">
        <div className="flex items-center justify-between px-4 py-2.5">
          <div className="flex items-center gap-3">
            <div className="flex items-center justify-center h-8 w-8 rounded-lg bg-violet-500/10">
              <Globe className="h-4 w-4 text-violet-500" />
            </div>
            <div>
              <h1 className="text-sm font-semibold leading-tight">Webhooks</h1>
              <p className="text-[11px] text-muted-foreground leading-tight">
                Capture, inspect & replay HTTP requests
              </p>
            </div>
          </div>

          <div className="flex items-center gap-4">
            <div className="hidden md:flex items-center gap-3 text-[11px] text-muted-foreground">
              <div className="flex items-center gap-1.5">
                <Inbox className="h-3.5 w-3.5" />
                <span className="font-medium text-foreground">{requests.length}</span> captured
              </div>
              <div className="h-3 w-px bg-border" />
              <div className="flex items-center gap-1.5">
                <Layers className="h-3.5 w-3.5" />
                {formatBytes(totalBytes)}
              </div>
              <div className="h-3 w-px bg-border" />
              <div className="flex items-center gap-1.5">
                {sseStatus === "connected" ? (
                  <Wifi className="h-3.5 w-3.5 text-emerald-500" />
                ) : (
                  <WifiOff className="h-3.5 w-3.5 text-amber-500" />
                )}
                <span className="capitalize">{sseStatus}</span>
              </div>
              <div className="h-3 w-px bg-border" />
              <div className="flex items-center gap-1.5">
                <Send className="h-3.5 w-3.5" />
                Forward{" "}
                <span
                  className={cn(
                    "font-medium",
                    config?.forward.enabled ? "text-emerald-500" : "text-muted-foreground",
                  )}
                >
                  {config?.forward.enabled ? "On" : "Off"}
                </span>
              </div>
            </div>

            <div className="flex items-center gap-1">
              <Button
                size="sm"
                variant="ghost"
                className="h-8 px-2"
                onClick={() => loadRequests()}
                disabled={loading}
              >
                <RefreshCcw className={cn("h-3.5 w-3.5 mr-1.5", loading && "animate-spin")} />
                Refresh
              </Button>
              <Button
                size="sm"
                variant="ghost"
                className="h-8 px-2"
                onClick={() => setConfigOpen(true)}
              >
                <Settings2 className="h-3.5 w-3.5 mr-1.5" />
                Config
              </Button>
              <Button
                size="sm"
                variant="ghost"
                className="h-8 px-2 text-rose-500 hover:text-rose-600"
                onClick={handleCleanup}
              >
                <Trash2 className="h-3.5 w-3.5 mr-1.5" />
                Clear
              </Button>
            </div>
          </div>
        </div>

        {/* Capture URL banner */}
        <div className="px-4 pb-2.5">
          <div className="flex items-center gap-2 rounded-md border border-dashed border-violet-500/30 bg-violet-500/5 px-3 py-1.5">
            <Zap className="h-3.5 w-3.5 text-violet-500 shrink-0" />
            <span className="text-[11px] text-muted-foreground shrink-0">Send webhooks to:</span>
            <code className="text-[11px] font-mono text-foreground truncate flex-1">
              {captureUrl}
            </code>
            <Button
              size="sm"
              variant="ghost"
              className="h-6 px-1.5"
              onClick={() => copyToClipboard(`${apiBase}/webhooks/`, "Base URL")}
            >
              <Copy className="h-3 w-3" />
            </Button>
          </div>
        </div>
      </div>

      <div className="flex flex-1 overflow-hidden">
        {/* List Panel */}
        <div className="w-[420px] shrink-0 border-r border-border flex flex-col bg-muted/20">
          {/* Search & filters */}
          <div className="shrink-0 px-3 py-2.5 border-b border-border space-y-2 bg-background">
            <div className="relative">
              <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
              <Input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search path, body, IP…"
                className="h-8 pl-8 text-xs"
              />
            </div>

            <div className="flex items-center gap-1 flex-wrap">
              {HTTP_METHODS.map((method) => {
                const isActive = methodFilter === method
                const style = method === "ALL" ? null : getMethodStyle(method)
                const count = methodCounts[method] ?? 0
                return (
                  <button
                    key={method}
                    onClick={() => setMethodFilter(method)}
                    className={cn(
                      "px-2 py-0.5 rounded text-[10px] font-mono font-bold border transition-all",
                      isActive
                        ? style
                          ? cn(style.bg, style.text, style.border)
                          : "bg-foreground text-background border-foreground"
                        : "border-transparent text-muted-foreground hover:text-foreground hover:bg-muted",
                    )}
                  >
                    {method}
                    {count > 0 && (
                      <span className={cn("ml-1 opacity-60", isActive && "opacity-100")}>
                        {count}
                      </span>
                    )}
                  </button>
                )
              })}
            </div>
          </div>

          {/* List */}
          <div className="flex-1 overflow-y-auto">
            {filteredRequests.length === 0 ? (
              <div className="flex flex-col items-center justify-center h-full p-8 text-center">
                <div className="h-12 w-12 rounded-full bg-muted flex items-center justify-center mb-3">
                  <Inbox className="h-5 w-5 text-muted-foreground" />
                </div>
                <p className="text-xs font-medium text-foreground">No webhooks yet</p>
                <p className="text-[11px] text-muted-foreground mt-1 max-w-[240px]">
                  Send a request to <code className="text-[10px]">{apiBase}/webhooks/anything</code>{" "}
                  to capture it here.
                </p>
              </div>
            ) : (
              <div>
                {filteredRequests.map((req) => {
                  const isSelected = selectedId === req.id
                  const isHighlighted = highlightedIds.has(req.id)
                  const style = getMethodStyle(req.method)
                  return (
                    <button
                      key={req.id}
                      onClick={() => setSelectedId(req.id)}
                      className={cn(
                        "w-full text-left px-3 py-2.5 border-b border-border/50 transition-all relative",
                        "hover:bg-background",
                        isSelected && "bg-background ring-1 ring-inset ring-violet-500/30",
                        isHighlighted && "animate-in fade-in slide-in-from-left-2 duration-500",
                      )}
                    >
                      {isHighlighted && (
                        <div className="absolute inset-y-0 left-0 w-0.5 bg-emerald-500 animate-pulse" />
                      )}
                      <div className="flex items-start gap-2">
                        <span
                          className={cn(
                            "shrink-0 px-1.5 py-0.5 rounded text-[9px] font-mono font-bold border",
                            style.bg,
                            style.text,
                            style.border,
                          )}
                        >
                          {req.method}
                        </span>
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-1.5">
                            <code className="text-xs font-mono font-medium text-foreground truncate">
                              {req.path}
                            </code>
                            {req.verification && (
                            req.verification.valid ? (
                              <ShieldCheck className="h-3 w-3 text-emerald-500 shrink-0" title="Signature valid" />
                            ) : (
                              <ShieldX className="h-3 w-3 text-rose-500 shrink-0" title={req.verification.error || "Signature invalid"} />
                            )
                          )}
                          {req.forward_result &&
                              (req.forward_result.error ? (
                                <XCircle className="h-3 w-3 text-rose-500 shrink-0" />
                              ) : (
                                <CheckCircle2 className="h-3 w-3 text-emerald-500 shrink-0" />
                              ))}
                          </div>
                          <div className="flex items-center gap-2 mt-0.5 text-[10px] text-muted-foreground">
                            <span className="flex items-center gap-1">
                              <Clock className="h-2.5 w-2.5" />
                              {formatDistanceToNow(new Date(req.received_at), { addSuffix: true })}
                            </span>
                            <span>·</span>
                            <span>{formatBytes(req.body_size_bytes)}</span>
                            <span>·</span>
                            <span className="truncate">{req.remote_addr}</span>
                          </div>
                        </div>
                        <ChevronRight
                          className={cn(
                            "h-3.5 w-3.5 text-muted-foreground/40 shrink-0 mt-0.5 transition-transform",
                            isSelected && "translate-x-0.5 text-violet-500",
                          )}
                        />
                      </div>
                    </button>
                  )
                })}
              </div>
            )}
          </div>
        </div>

        {/* Detail Panel */}
        <div className="flex-1 overflow-y-auto">
          {selectedDetail ? (
            <WebhookDetail
              request={selectedDetail}
              onReplay={() => {
                setReplayUrl(config?.forward.target_url ?? "")
                setReplayOpen(true)
              }}
              onCopy={copyToClipboard}
              bodyView={bodyView}
              onBodyViewChange={setBodyView}
            />
          ) : (
            <div className="flex flex-col items-center justify-center h-full p-8 text-center">
              <div className="h-16 w-16 rounded-full bg-violet-500/10 flex items-center justify-center mb-4">
                <Globe className="h-7 w-7 text-violet-500" />
              </div>
              <h2 className="text-sm font-semibold text-foreground">Listening for webhooks</h2>
              <p className="text-xs text-muted-foreground mt-1 max-w-md">
                Pick a request from the list, or send one to{" "}
                <code className="text-[11px] bg-muted px-1 py-0.5 rounded">
                  {apiBase}/webhooks/...
                </code>
              </p>
            </div>
          )}
        </div>
      </div>

      {/* Config Dialog */}
      {config && (
        <ConfigDialog
          open={configOpen}
          onOpenChange={setConfigOpen}
          config={config}
          onSave={handleSaveConfig}
        />
      )}

      {/* Replay Dialog */}
      <Dialog open={replayOpen} onOpenChange={setReplayOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Play className="h-4 w-4 text-violet-500" />
              Replay Webhook
            </DialogTitle>
            <DialogDescription>
              Resend the captured request to a target URL. Path and query are appended automatically.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label htmlFor="replay-url" className="text-xs">
              Target URL
            </Label>
            <Input
              id="replay-url"
              value={replayUrl}
              onChange={(e) => setReplayUrl(e.target.value)}
              placeholder="https://example.com"
              className="font-mono text-xs"
            />
            {selectedDetail && (
              <p className="text-[11px] text-muted-foreground">
                Will send <code className="font-mono">{selectedDetail.method}</code>{" "}
                <code className="font-mono">{selectedDetail.path}</code>
              </p>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" size="sm" onClick={() => setReplayOpen(false)}>
              Cancel
            </Button>
            <Button size="sm" onClick={handleReplay} disabled={replayLoading}>
              <Play className="h-3.5 w-3.5 mr-1.5" />
              {replayLoading ? "Replaying…" : "Replay"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}

// ----- Detail component -----

function WebhookDetail({
  request,
  onReplay,
  onCopy,
  bodyView,
  onBodyViewChange,
}: {
  request: WebhookRequest
  onReplay: () => void
  onCopy: (text: string, label: string) => void
  bodyView: "pretty" | "raw"
  onBodyViewChange: (v: "pretty" | "raw") => void
}) {
  const style = getMethodStyle(request.method)
  const { formatted: bodyFormatted, isJSON } = useMemo(() => tryFormatJSON(request.body), [
    request.body,
  ])
  const headerEntries = Object.entries(request.headers).sort(([a], [b]) => a.localeCompare(b))

  return (
    <div className="max-w-4xl mx-auto p-6 space-y-4">
      {/* Top metadata */}
      <Card className="p-4 border-border/60">
        <div className="flex items-start gap-3">
          <span
            className={cn(
              "shrink-0 px-2.5 py-1 rounded-md text-xs font-mono font-bold border",
              style.bg,
              style.text,
              style.border,
            )}
          >
            {request.method}
          </span>
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2">
              <code className="text-base font-mono font-semibold text-foreground break-all">
                {request.path}
              </code>
              <Button
                size="sm"
                variant="ghost"
                className="h-6 w-6 p-0 shrink-0"
                onClick={() => onCopy(request.path, "Path")}
              >
                <Copy className="h-3 w-3" />
              </Button>
            </div>
            {request.query && (
              <p className="text-[11px] text-muted-foreground mt-1 font-mono">?{request.query}</p>
            )}
          </div>
          <Button size="sm" onClick={onReplay} className="shrink-0">
            <Play className="h-3.5 w-3.5 mr-1.5" />
            Replay
          </Button>
        </div>

        <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mt-4 pt-4 border-t border-border/60">
          <MetaItem
            icon={<Clock className="h-3.5 w-3.5" />}
            label="Received"
            value={formatDistanceToNow(new Date(request.received_at), { addSuffix: true })}
            sub={new Date(request.received_at).toLocaleString()}
          />
          <MetaItem
            icon={<Network className="h-3.5 w-3.5" />}
            label="From"
            value={request.remote_addr}
            sub={request.user_agent || "unknown agent"}
          />
          <MetaItem
            icon={<Layers className="h-3.5 w-3.5" />}
            label="Body Size"
            value={formatBytes(request.body_size_bytes)}
            sub={request.content_type || "no content-type"}
          />
          <MetaItem
            icon={<Activity className="h-3.5 w-3.5" />}
            label="Replays"
            value={String(request.state.replay_count)}
            sub={
              request.state.last_replayed
                ? formatDistanceToNow(new Date(request.state.last_replayed), { addSuffix: true })
                : "never replayed"
            }
          />
        </div>

        {/* Verification result */}
        {request.verification && (
          <div
            className={cn(
              "mt-4 px-3 py-2 rounded-md border text-xs flex items-center gap-2",
              request.verification.valid
                ? "border-emerald-500/30 bg-emerald-500/5 text-emerald-600 dark:text-emerald-400"
                : "border-rose-500/30 bg-rose-500/5 text-rose-600 dark:text-rose-400",
            )}
          >
            {request.verification.valid ? (
              <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
            ) : (
              <ShieldX className="h-3.5 w-3.5 shrink-0" />
            )}
            <span className="font-medium">Signature:</span>
            {request.verification.valid ? (
              <span>Valid</span>
            ) : (
              <span>{request.verification.error || "Invalid"}</span>
            )}
            {request.verification.webhook_id && (
              <code className="font-mono truncate ml-auto opacity-70">
                ID: {request.verification.webhook_id}
              </code>
            )}
          </div>
        )}

        {/* Forward result */}
        {request.forward_result && (
          <div
            className={cn(
              "mt-4 px-3 py-2 rounded-md border text-xs flex items-center gap-2",
              request.forward_result.error
                ? "border-rose-500/30 bg-rose-500/5 text-rose-600 dark:text-rose-400"
                : "border-emerald-500/30 bg-emerald-500/5 text-emerald-600 dark:text-emerald-400",
            )}
          >
            {request.forward_result.error ? (
              <XCircle className="h-3.5 w-3.5 shrink-0" />
            ) : (
              <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
            )}
            <span className="font-medium">Auto-forwarded:</span>
            <code className="font-mono truncate">{request.forward_result.url}</code>
            <span className="ml-auto shrink-0">
              {request.forward_result.error
                ? request.forward_result.error
                : `HTTP ${request.forward_result.status_code} · ${request.forward_result.duration_ms}ms`}
            </span>
          </div>
        )}
      </Card>

      {/* Body & Headers tabs */}
      <Tabs defaultValue="body" className="w-full">
        <div className="flex items-center justify-between">
          <TabsList className="h-8">
            <TabsTrigger value="body" className="text-xs h-6">
              <Code2 className="h-3.5 w-3.5 mr-1.5" />
              Body
            </TabsTrigger>
            <TabsTrigger value="headers" className="text-xs h-6">
              <Filter className="h-3.5 w-3.5 mr-1.5" />
              Headers ({headerEntries.length})
            </TabsTrigger>
          </TabsList>

          <div className="flex items-center gap-1">
            {isJSON && (
              <div className="flex items-center rounded-md border border-border h-7 p-0.5">
                <button
                  onClick={() => onBodyViewChange("pretty")}
                  className={cn(
                    "px-2 h-6 text-[10px] font-medium rounded",
                    bodyView === "pretty"
                      ? "bg-foreground text-background"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  Pretty
                </button>
                <button
                  onClick={() => onBodyViewChange("raw")}
                  className={cn(
                    "px-2 h-6 text-[10px] font-medium rounded",
                    bodyView === "raw"
                      ? "bg-foreground text-background"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  Raw
                </button>
              </div>
            )}
            <Button
              size="sm"
              variant="ghost"
              className="h-7 w-7 p-0"
              onClick={() => onCopy(request.body, "Body")}
            >
              <Copy className="h-3 w-3" />
            </Button>
          </div>
        </div>

        <TabsContent value="body" className="mt-2">
          <Card className="p-0 overflow-hidden border-border/60">
            {request.body ? (
              <pre className="text-xs font-mono p-4 overflow-x-auto bg-muted/30 max-h-[500px]">
                <code className={cn(isJSON && bodyView === "pretty" && "language-json")}>
                  {bodyView === "pretty" ? bodyFormatted : request.body}
                </code>
              </pre>
            ) : (
              <div className="p-8 text-center text-xs text-muted-foreground">
                <span className="italic">Empty body</span>
              </div>
            )}
            {isJSON && (
              <div className="px-3 py-1.5 border-t border-border/60 bg-background flex items-center gap-1.5">
                <Badge variant="outline" className="text-[9px] h-4 px-1.5">
                  JSON
                </Badge>
                <span className="text-[10px] text-muted-foreground">
                  Auto-detected and formatted
                </span>
              </div>
            )}
          </Card>
        </TabsContent>

        <TabsContent value="headers" className="mt-2">
          <Card className="border-border/60 overflow-hidden">
            <div className="divide-y divide-border/50">
              {headerEntries.length === 0 ? (
                <div className="p-6 text-center text-xs text-muted-foreground">No headers</div>
              ) : (
                headerEntries.map(([key, value]) => (
                  <div
                    key={key}
                    className="grid grid-cols-[180px_1fr] gap-3 px-3 py-2 hover:bg-muted/30 items-start"
                  >
                    <span className="text-[11px] font-mono font-medium text-muted-foreground truncate">
                      {key}
                    </span>
                    <span className="text-[11px] font-mono text-foreground break-all">{value}</span>
                  </div>
                ))
              )}
            </div>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  )
}

function MetaItem({
  icon,
  label,
  value,
  sub,
}: {
  icon: React.ReactNode
  label: string
  value: string
  sub?: string
}) {
  return (
    <div className="min-w-0">
      <div className="flex items-center gap-1 text-[10px] text-muted-foreground uppercase tracking-wide font-medium">
        {icon}
        {label}
      </div>
      <div className="text-xs font-medium text-foreground mt-0.5 truncate">{value}</div>
      {sub && <div className="text-[10px] text-muted-foreground mt-0.5 truncate">{sub}</div>}
    </div>
  )
}

// ----- Config dialog -----

function ConfigDialog({
  open,
  onOpenChange,
  config,
  onSave,
}: {
  open: boolean
  onOpenChange: (v: boolean) => void
  config: WebhookConfig
  onSave: (cfg: WebhookConfig) => Promise<void> | void
}) {
  const [draft, setDraft] = useState<WebhookConfig>(config)
  const [showSecret, setShowSecret] = useState(false)

  useEffect(() => {
    setDraft(config)
    setShowSecret(false)
  }, [config, open])

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Settings2 className="h-4 w-4 text-violet-500" />
            Webhook Settings
          </DialogTitle>
          <DialogDescription>
            Configure forwarding to your local service and the response sent back to senders.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-5">
          {/* Forwarding */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <Label className="text-xs font-semibold">Auto-forward</Label>
                <p className="text-[11px] text-muted-foreground">
                  Forward each captured request to your service
                </p>
              </div>
              <Switch
                checked={draft.forward.enabled}
                onCheckedChange={(checked) =>
                  setDraft({ ...draft, forward: { ...draft.forward, enabled: checked } })
                }
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="target-url" className="text-[11px]">
                Target URL (path will be appended)
              </Label>
              <Input
                id="target-url"
                value={draft.forward.target_url}
                onChange={(e) =>
                  setDraft({ ...draft, forward: { ...draft.forward, target_url: e.target.value } })
                }
                placeholder="http://localhost:3000"
                className="font-mono text-xs h-8"
              />
            </div>

            <div className="grid grid-cols-3 gap-2">
              <div>
                <Label className="text-[11px]">Timeout (s)</Label>
                <Input
                  type="number"
                  value={draft.forward.timeout_seconds}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      forward: { ...draft.forward, timeout_seconds: parseInt(e.target.value) || 30 },
                    })
                  }
                  className="text-xs h-8"
                />
              </div>
              <div>
                <Label className="text-[11px]">Retries</Label>
                <Input
                  type="number"
                  value={draft.forward.retry_count}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      forward: { ...draft.forward, retry_count: parseInt(e.target.value) || 0 },
                    })
                  }
                  className="text-xs h-8"
                />
              </div>
              <div>
                <Label className="text-[11px]">Retry delay (ms)</Label>
                <Input
                  type="number"
                  value={draft.forward.retry_delay_ms}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      forward: { ...draft.forward, retry_delay_ms: parseInt(e.target.value) || 1000 },
                    })
                  }
                  className="text-xs h-8"
                />
              </div>
            </div>
          </div>

          <div className="h-px bg-border" />

          {/* Verification */}
          <div className="space-y-3">
            <div>
              <Label className="text-xs font-semibold">Signature Verification</Label>
              <p className="text-[11px] text-muted-foreground">
                Standard Webhooks secret to verify incoming signatures. Accepts Base64 or plain text.
              </p>
            </div>

            <div className="space-y-2">
              <Label htmlFor="verification-secret" className="text-[11px]">
                Secret
              </Label>
              <div className="relative">
                <Input
                  id="verification-secret"
                  type={showSecret ? "text" : "password"}
                  value={draft.verification_secret}
                  onChange={(e) =>
                    setDraft({ ...draft, verification_secret: e.target.value })
                  }
                  placeholder="WYjlfOHVloHuNSJymgft3hIRmAx4UAKC"
                  className="font-mono text-xs h-8 pr-9"
                />
                <button
                  type="button"
                  onClick={() => setShowSecret(!showSecret)}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                >
                  {showSecret ? (
                    <EyeOff className="h-3.5 w-3.5" />
                  ) : (
                    <Eye className="h-3.5 w-3.5" />
                  )}
                </button>
              </div>
              <p className="text-[10px] text-muted-foreground">
                Leave empty to disable verification. Webhooks with{" "}
                <code className="text-[9px]">Webhook-Id</code>,{" "}
                <code className="text-[9px]">Webhook-Timestamp</code>,{" "}
                <code className="text-[9px]">Webhook-Signature</code> headers will be verified.
              </p>
            </div>
          </div>

          <div className="h-px bg-border" />

          {/* Response */}
          <div className="space-y-3">
            <div>
              <Label className="text-xs font-semibold">Response to sender</Label>
              <p className="text-[11px] text-muted-foreground">
                What deadLetter responds with when receiving a webhook
              </p>
            </div>

            <div className="grid grid-cols-3 gap-2">
              <div>
                <Label className="text-[11px]">Status code</Label>
                <Input
                  type="number"
                  value={draft.response.status_code}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      response: { ...draft.response, status_code: parseInt(e.target.value) || 200 },
                    })
                  }
                  className="text-xs h-8"
                />
              </div>
              <div className="col-span-2">
                <Label className="text-[11px]">Body</Label>
                <Input
                  value={draft.response.body}
                  onChange={(e) =>
                    setDraft({ ...draft, response: { ...draft.response, body: e.target.value } })
                  }
                  className="font-mono text-xs h-8"
                />
              </div>
            </div>
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" size="sm" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button size="sm" onClick={() => onSave(draft)}>
            Save settings
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
