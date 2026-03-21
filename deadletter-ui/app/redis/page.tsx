"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import {
  Database,
  Activity,
  Radio,
  Server,
  Search,
  Send,
  RefreshCcw,
  Circle,
  Loader2,
  Key,
  Hash,
  Copy,
  ChevronRight,
} from "lucide-react"
import { cn } from "@/lib/utils"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { toast } from "sonner"
import {
  fetchRedisConfig,
  fetchRedisInfo,
  fetchRedisChannels,
  publishRedisMessage,
  fetchRedisKeys,
  subscribeRedisAll,
} from "@/lib/api/redis-client"
import type {
  RedisConfigResponse,
  RedisInfoResponse,
  ChannelInfo,
  ChannelMessage,
} from "@/lib/api/redis-types"

type Section = "overview" | "channels" | "keys" | string

type NavItem = {
  id: Section
  label: string
  icon: React.ReactNode
  count?: number
}

// ─────────────────── Helpers ───────────────────

function LoadingState() {
  return (
    <div className="flex-1 flex items-center justify-center">
      <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
    </div>
  )
}

function EmptySection({ title, subtitle }: { title: string; subtitle: string }) {
  return (
    <div className="flex-1 flex flex-col items-center justify-center gap-2 py-12">
      <p className="text-sm font-medium text-muted-foreground">{title}</p>
      <p className="text-xs text-muted-foreground/60">{subtitle}</p>
    </div>
  )
}

// ─────────────────── Overview ───────────────────

function OverviewContent({
  config,
  info,
  channels,
  loading,
  recentMessages,
  onSelectChannel,
}: {
  config: RedisConfigResponse | null
  info: RedisInfoResponse | null
  channels: ChannelInfo[]
  loading: boolean
  recentMessages: ChannelMessage[]
  onSelectChannel: (name: string) => void
}) {
  if (loading) return <LoadingState />

  return (
    <div className="space-y-6">
      <div className="rounded-xl border bg-card p-5">
        <div className="flex items-center gap-3 mb-4">
          <div className={cn(
            "flex items-center justify-center h-10 w-10 rounded-lg",
            config?.connected ? "bg-emerald-500/10" : "bg-amber-500/10",
          )}>
            <Database className={cn("h-5 w-5", config?.connected ? "text-emerald-500" : "text-amber-500")} />
          </div>
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2">
              <h2 className="text-sm font-semibold text-foreground">Redis Server</h2>
              <span className={cn(
                "inline-flex items-center gap-1.5 text-[11px] font-medium",
                config?.connected ? "text-emerald-500" : "text-amber-500",
              )}>
                <span className={cn("h-1.5 w-1.5 rounded-full", config?.connected ? "bg-emerald-500" : "bg-amber-500")} />
                {config?.connected ? "Connected" : "Disconnected"}
              </span>
            </div>
            <p className="text-[11px] text-muted-foreground font-mono truncate mt-0.5">
              {config?.config?.addr ?? "not configured"}
              {info?.info?.version ? ` · v${info.info.version}` : ""}
            </p>
          </div>
        </div>
        <div className="grid grid-cols-4 gap-4">
          {[
            { label: "Keys", value: info ? info.keys.toLocaleString() : "—", sub: `db${config?.config?.db ?? 0}`, color: "text-blue-500" },
            { label: "Channels", value: String(channels.length), sub: channels.reduce((s, c) => s + c.subscribers, 0) + " subs", color: "text-purple-500" },
            { label: "Clients", value: info?.info?.connected_clients?.toString() ?? "—", sub: info?.info?.used_memory_human ?? "—", color: "text-orange-500" },
            { label: "Uptime", value: info?.info?.uptime_seconds ? formatUptime(info.info.uptime_seconds) : "—", sub: info?.info?.mode ?? "standalone", color: "text-emerald-500" },
          ].map((stat) => (
            <div key={stat.label} className="space-y-0.5">
              <p className="text-[10px] uppercase tracking-wider text-muted-foreground">{stat.label}</p>
              <p className="text-xl font-bold text-foreground tabular-nums">{stat.value}</p>
              <p className={cn("text-[10px]", stat.color)}>{stat.sub}</p>
            </div>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-6">
        {/* Active channels */}
        <div className="space-y-3">
          <h3 className="text-xs font-semibold text-foreground uppercase tracking-wider">Active Channels</h3>
          {channels.length === 0 ? (
            <p className="text-xs text-muted-foreground">No active channels</p>
          ) : (
            <div className="space-y-1.5">
              {channels.slice(0, 10).map((ch) => (
                <button
                  key={ch.name}
                  className="w-full flex items-center justify-between rounded-md border px-3 py-2 hover:bg-muted/20 transition-colors text-left"
                  onClick={() => onSelectChannel(ch.name)}
                >
                  <div className="flex items-center gap-2">
                    <Radio className="h-3 w-3 text-purple-500" />
                    <span className="text-xs font-mono text-foreground">{ch.name}</span>
                  </div>
                  <Badge variant="secondary" className="text-[10px]">
                    {ch.subscribers} sub{ch.subscribers !== 1 ? "s" : ""}
                  </Badge>
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Live activity */}
        <div className="space-y-3">
          <div className="flex items-center gap-2">
            <h3 className="text-xs font-semibold text-foreground uppercase tracking-wider">Live activity</h3>
            {recentMessages.length > 0 && (
              <span className="flex h-2 w-2">
                <span className="animate-ping absolute inline-flex h-2 w-2 rounded-full bg-emerald-400 opacity-75" />
                <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500" />
              </span>
            )}
          </div>
          {recentMessages.length === 0 ? (
            <p className="text-xs text-muted-foreground">Waiting for messages...</p>
          ) : (
            <div className="space-y-1">
              {recentMessages
                .slice(-15)
                .reverse()
                .map((msg, i) => (
                  <div
                    key={`${msg.channel}-${msg.timestamp}-${i}`}
                    className="flex items-center gap-2 text-[11px] py-1 px-2 rounded hover:bg-muted/30 cursor-pointer transition-colors"
                    onClick={() => onSelectChannel(msg.channel)}
                  >
                    <span className="text-muted-foreground shrink-0">
                      {new Date(msg.timestamp).toLocaleTimeString()}
                    </span>
                    <Badge variant="outline" className="text-[9px] shrink-0">
                      {msg.channel}
                    </Badge>
                    <span className="font-mono text-muted-foreground truncate">
                      {msg.payload.length > 80 ? msg.payload.slice(0, 80) + "…" : msg.payload}
                    </span>
                  </div>
                ))}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

// ─────────────────── Channel Detail ───────────────────

function ChannelDetailContent({
  channelName,
  onBack,
}: {
  channelName: string
  onBack: () => void
}) {
  const [messages, setMessages] = useState<ChannelMessage[]>([])
  const [selectedMessage, setSelectedMessage] = useState<ChannelMessage | null>(null)
  const [publishChannel, setPublishChannel] = useState(channelName)
  const [publishMessage, setPublishMessage] = useState("")
  const [publishing, setPublishing] = useState(false)
  const eventSourceRef = useRef<EventSource | null>(null)

  // Auto-subscribe via SSE
  useEffect(() => {
    const es = subscribeRedisAll(channelName, (msg) => {
      setMessages((prev) => [msg, ...prev].slice(0, 500))
    })
    eventSourceRef.current = es

    return () => {
      es.close()
      eventSourceRef.current = null
    }
  }, [channelName])

  const handlePublish = async () => {
    if (!publishMessage.trim()) return
    setPublishing(true)
    try {
      const result = await publishRedisMessage(publishChannel, publishMessage)
      toast.success(`Published to ${publishChannel} (${result.receivers} receivers)`)
      setPublishMessage("")
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed to publish")
    } finally {
      setPublishing(false)
    }
  }

  const tryParseJSON = (s: string) => {
    try {
      return JSON.stringify(JSON.parse(s), null, 2)
    } catch {
      return null
    }
  }

  return (
    <div className="flex flex-col h-full">
      <div className="flex items-center justify-between mb-4">
        <div className="flex items-center gap-3">
          <Button variant="ghost" size="sm" className="h-7 gap-1 text-xs" onClick={onBack}>
            ← Back
          </Button>
          <div>
            <h2 className="text-lg font-semibold text-foreground flex items-center gap-2">
              <Radio className="h-4 w-4 text-purple-500" />
              {channelName}
            </h2>
            <div className="flex items-center gap-2 mt-0.5">
              <span className="flex h-2 w-2">
                <span className="animate-ping absolute inline-flex h-2 w-2 rounded-full bg-emerald-400 opacity-75" />
                <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500" />
              </span>
              <span className="text-xs text-muted-foreground">Live — {messages.length} messages received</span>
            </div>
          </div>
        </div>
      </div>

      {/* Publish form */}
      <div className="flex items-center gap-2 mb-4 p-3 rounded-lg border bg-card transition-colors focus-within:ring-2 focus-within:ring-ring/50 focus-within:border-ring">
        <input
          className="flex-1 text-xs bg-transparent outline-none placeholder:text-muted-foreground font-mono"
          placeholder="Type a message to publish..."
          value={publishMessage}
          onChange={(e) => setPublishMessage(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && handlePublish()}
        />
        <Button
          size="sm"
          className="h-7 gap-1 text-xs"
          onClick={handlePublish}
          disabled={publishing || !publishMessage.trim()}
        >
          <Send className="h-3 w-3" />
          Publish
        </Button>
      </div>

      {/* Messages */}
      <div className="flex-1 flex gap-4 min-h-0">
        <div className="flex-1 overflow-auto rounded-lg border">
          {messages.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-12">
              <Radio className="h-8 w-8 text-muted-foreground/30 mb-2" />
              <p className="text-xs text-muted-foreground">Listening for messages on this channel...</p>
            </div>
          ) : (
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b bg-muted/30 sticky top-0">
                  {["Time", "Channel", "Payload"].map((col) => (
                    <th key={col} className="text-left px-4 py-2.5 font-medium text-muted-foreground">
                      {col}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {messages.map((msg, i) => (
                  <tr
                    key={`${msg.timestamp}-${i}`}
                    className={cn(
                      "border-b last:border-b-0 hover:bg-muted/20 transition-colors cursor-pointer",
                      selectedMessage === msg && "bg-muted/30",
                    )}
                    onClick={() => setSelectedMessage(msg)}
                  >
                    <td className="px-4 py-2.5 text-muted-foreground whitespace-nowrap">
                      {new Date(msg.timestamp).toLocaleTimeString()}
                    </td>
                    <td className="px-4 py-2.5">
                      <Badge variant="outline" className="text-[10px] font-mono">
                        {msg.channel}
                      </Badge>
                    </td>
                    <td className="px-4 py-2.5 font-mono text-foreground max-w-md truncate">
                      {msg.payload.length > 100 ? msg.payload.slice(0, 100) + "…" : msg.payload}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        {/* Detail panel */}
        {selectedMessage && (
          <div className="w-96 shrink-0 rounded-lg border bg-card overflow-auto">
            <div className="p-4 border-b bg-muted/30 flex items-center justify-between">
              <span className="text-xs font-semibold text-foreground">Message Detail</span>
              <Button
                variant="ghost"
                size="icon"
                className="h-6 w-6"
                onClick={() => {
                  navigator.clipboard.writeText(selectedMessage.payload)
                  toast.success("Copied to clipboard")
                }}
              >
                <Copy className="h-3 w-3" />
              </Button>
            </div>
            <div className="p-4 space-y-3">
              <div>
                <p className="text-[10px] uppercase tracking-wider text-muted-foreground mb-1">Channel</p>
                <p className="text-xs font-mono text-foreground">{selectedMessage.channel}</p>
              </div>
              {selectedMessage.pattern && (
                <div>
                  <p className="text-[10px] uppercase tracking-wider text-muted-foreground mb-1">Pattern</p>
                  <p className="text-xs font-mono text-foreground">{selectedMessage.pattern}</p>
                </div>
              )}
              <div>
                <p className="text-[10px] uppercase tracking-wider text-muted-foreground mb-1">Timestamp</p>
                <p className="text-xs font-mono text-foreground">
                  {new Date(selectedMessage.timestamp).toISOString()}
                </p>
              </div>
              <div>
                <p className="text-[10px] uppercase tracking-wider text-muted-foreground mb-1">Payload</p>
                <pre className="text-xs font-mono text-foreground bg-muted/30 rounded p-3 overflow-auto max-h-80 whitespace-pre-wrap break-all">
                  {tryParseJSON(selectedMessage.payload) ?? selectedMessage.payload}
                </pre>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

// ─────────────────── Keys ───────────────────

function KeysContent({ loading }: { loading: boolean }) {
  const [keys, setKeys] = useState<string[]>([])
  const [search, setSearch] = useState("")
  const [keysLoading, setKeysLoading] = useState(false)

  const loadKeys = useCallback(async () => {
    setKeysLoading(true)
    try {
      const result = await fetchRedisKeys(search || "*", 200)
      setKeys(result.keys ?? [])
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed to load keys")
    } finally {
      setKeysLoading(false)
    }
  }, [search])

  useEffect(() => {
    loadKeys()
  }, [loadKeys])

  if (loading) return <LoadingState />

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-lg font-semibold text-foreground">Keys</h2>
          <p className="text-xs text-muted-foreground mt-0.5">{keys.length} keys found</p>
        </div>
        <div className="flex items-center gap-2">
          <div className="flex items-center gap-2 border rounded-md px-3 py-1.5 bg-background transition-colors focus-within:ring-2 focus-within:ring-ring/50 focus-within:border-ring">
            <Search className="h-3.5 w-3.5 text-muted-foreground" />
            <input
              className="text-xs bg-transparent outline-none placeholder:text-muted-foreground w-40"
              placeholder="Search pattern (e.g. user:*)..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <Button variant="ghost" size="icon" className="h-8 w-8" onClick={loadKeys}>
            <RefreshCcw className="h-3.5 w-3.5" />
          </Button>
        </div>
      </div>

      {keysLoading ? (
        <LoadingState />
      ) : keys.length === 0 ? (
        <EmptySection title="No keys found" subtitle={search ? "Try a different pattern" : "Database is empty"} />
      ) : (
        <div className="rounded-lg border overflow-hidden">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b bg-muted/30">
                <th className="text-left px-4 py-2.5 font-medium text-muted-foreground">Key</th>
              </tr>
            </thead>
            <tbody>
              {keys.map((key) => (
                <tr key={key} className="border-b last:border-b-0 hover:bg-muted/20 transition-colors">
                  <td className="px-4 py-2.5">
                    <div className="flex items-center gap-2">
                      <Key className="h-3 w-3 text-muted-foreground" />
                      <span className="font-mono text-foreground">{key}</span>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}

// ─────────────────── Main Page ───────────────────

export default function RedisPage() {
  const [activeSection, setActiveSection] = useState<Section>("overview")
  const [selectedChannel, setSelectedChannel] = useState<string | null>(null)
  const activeSectionRef = useRef(activeSection)

  const [config, setConfig] = useState<RedisConfigResponse | null>(null)
  const [info, setInfo] = useState<RedisInfoResponse | null>(null)
  const [channels, setChannels] = useState<ChannelInfo[]>([])
  const [loading, setLoading] = useState(true)
  const [recentMessages, setRecentMessages] = useState<ChannelMessage[]>([])

  useEffect(() => {
    activeSectionRef.current = activeSection
  }, [activeSection])

  // Initial data load
  const loadData = useCallback(async () => {
    setLoading(true)
    try {
      const [cfgRes, infoRes, channelsRes] = await Promise.allSettled([
        fetchRedisConfig(),
        fetchRedisInfo(),
        fetchRedisChannels(),
      ])
      if (cfgRes.status === "fulfilled") setConfig(cfgRes.value)
      if (infoRes.status === "fulfilled") setInfo(infoRes.value)
      if (channelsRes.status === "fulfilled") setChannels(channelsRes.value.channels ?? [])
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    loadData()
  }, [loadData])

  // Global SSE: subscribe to all channels for live activity
  useEffect(() => {
    if (!config?.connected) return

    const es = subscribeRedisAll("*", (msg) => {
      setRecentMessages((prev) => [...prev, msg].slice(-50))
    })

    return () => es.close()
  }, [config?.connected])

  const navItems: NavItem[] = [
    { id: "overview", label: "Overview", icon: <Activity className="h-3.5 w-3.5" /> },
    {
      id: "channels",
      label: "Channels",
      icon: <Radio className="h-3.5 w-3.5" />,
      count: channels.length,
    },
    {
      id: "keys",
      label: "Keys",
      icon: <Key className="h-3.5 w-3.5" />,
      count: info?.keys,
    },
  ]

  const handleSelectChannel = (name: string) => {
    setSelectedChannel(name)
    setActiveSection(`channel:${name}`)
  }

  const content = (() => {
    if (activeSection.startsWith("channel:") || selectedChannel) {
      const ch = selectedChannel || activeSection.replace("channel:", "")
      return (
        <ChannelDetailContent
          channelName={ch}
          onBack={() => {
            setSelectedChannel(null)
            setActiveSection("channels")
          }}
        />
      )
    }

    switch (activeSection) {
      case "overview":
        return (
          <OverviewContent
            config={config}
            info={info}
            channels={channels}
            loading={loading}
            recentMessages={recentMessages}
            onSelectChannel={handleSelectChannel}
          />
        )
      case "channels":
        return (
          <ChannelsContent
            channels={channels}
            loading={loading}
            onSelectChannel={handleSelectChannel}
            onRefresh={loadData}
          />
        )
      case "keys":
        return <KeysContent loading={loading} />
      default:
        return null
    }
  })()

  return (
    <div className="flex-1 flex min-h-0">
      {/* Sidebar */}
      <div className="w-56 shrink-0 border-r bg-background overflow-y-auto">
        <div className="p-3">
          <div className="flex items-center gap-2 px-2 mb-3">
            <Database className="h-4 w-4 text-red-500" />
            <span className="text-xs font-semibold text-foreground">Redis</span>
            <span className={cn(
              "ml-auto inline-flex items-center gap-1.5 text-[10px]",
              config?.connected ? "text-emerald-500" : "text-muted-foreground",
            )}>
              <span className={cn("h-1.5 w-1.5 rounded-full", config?.connected ? "bg-emerald-500" : "bg-muted-foreground/40")} />
              {config?.connected ? "Live" : "Off"}
            </span>
          </div>

          <nav className="space-y-0.5">
            {navItems.map((item) => (
              <button
                key={item.id}
                className={cn(
                  "w-full flex items-center gap-2 px-2 py-1.5 rounded-md text-xs select-none transition-colors",
                  activeSection === item.id
                    ? "bg-primary text-primary-foreground"
                    : "text-muted-foreground hover:text-foreground hover:bg-muted/50",
                )}
                onClick={() => {
                  setActiveSection(item.id)
                  setSelectedChannel(null)
                }}
              >
                {item.icon}
                <span className="flex-1 text-left">{item.label}</span>
                {item.count !== undefined && (
                  <span className="text-[10px] opacity-60">{item.count}</span>
                )}
              </button>
            ))}
          </nav>
        </div>
      </div>

      {/* Main content */}
      <div className="flex-1 overflow-auto p-6">{content}</div>
    </div>
  )
}

// ─────────────────── Channels List ───────────────────

function ChannelsContent({
  channels,
  loading,
  onSelectChannel,
  onRefresh,
}: {
  channels: ChannelInfo[]
  loading: boolean
  onSelectChannel: (name: string) => void
  onRefresh: () => void
}) {
  const [search, setSearch] = useState("")
  const filtered = channels.filter(
    (c) => !search || c.name.toLowerCase().includes(search.toLowerCase()),
  )

  if (loading) return <LoadingState />

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-lg font-semibold text-foreground">Channels</h2>
          <p className="text-xs text-muted-foreground mt-0.5">
            {channels.length} active pub/sub channels
          </p>
        </div>
        <div className="flex items-center gap-2">
          <div className="flex items-center gap-2 border rounded-md px-3 py-1.5 bg-background transition-colors focus-within:ring-2 focus-within:ring-ring/50 focus-within:border-ring">
            <Search className="h-3.5 w-3.5 text-muted-foreground" />
            <input
              className="text-xs bg-transparent outline-none placeholder:text-muted-foreground w-40"
              placeholder="Search channels..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <Button variant="ghost" size="icon" className="h-8 w-8" onClick={onRefresh}>
            <RefreshCcw className="h-3.5 w-3.5" />
          </Button>
        </div>
      </div>

      {filtered.length === 0 ? (
        <EmptySection
          title="No active channels"
          subtitle={search ? "Try a different search" : "Publish to a channel to see it here"}
        />
      ) : (
        <div className="rounded-lg border overflow-hidden">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b bg-muted/30">
                {["Channel", "Subscribers", ""].map((col) => (
                  <th key={col} className="text-left px-4 py-2.5 font-medium text-muted-foreground">
                    {col}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {filtered.map((ch) => (
                <tr
                  key={ch.name}
                  className="border-b last:border-b-0 hover:bg-muted/20 transition-colors cursor-pointer"
                  onClick={() => onSelectChannel(ch.name)}
                >
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-2">
                      <Radio className="h-3 w-3 text-purple-500" />
                      <span className="font-medium text-foreground font-mono">{ch.name}</span>
                    </div>
                  </td>
                  <td className="px-4 py-3 text-muted-foreground">{ch.subscribers}</td>
                  <td className="px-4 py-3 text-right">
                    <ChevronRight className="h-3.5 w-3.5 text-muted-foreground inline" />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}

function formatUptime(seconds: number): string {
  if (seconds < 60) return `${seconds}s`
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m`
  if (seconds < 86400) return `${Math.floor(seconds / 3600)}h`
  return `${Math.floor(seconds / 86400)}d`
}
