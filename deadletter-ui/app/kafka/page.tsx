"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { useSoundSetting } from "@/components/nav-actions-context"
import { useSound } from "@/hooks/use-sound"
import {
  Box,
  BarChart3,
  Users,
  Server,
  FileText,
  MessageSquare,
  ChevronRight,
  Search,
  Plus,
  MoreHorizontal,
  ArrowUpDown,
  Circle,
  Layers,
  RefreshCcw,
  Trash2,
  Send,
  RotateCcw,
  AlertCircle,
  Loader2,
  Copy,
  Download,
} from "lucide-react"
import { cn } from "@/lib/utils"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { toast } from "sonner"
import {
  fetchKafkaConfig,
  fetchBrokers,
  fetchTopics,
  fetchTopic,
  createTopic,
  deleteTopic,
  browseMessages,
  produceMessage,
  fetchConsumerGroups,
  fetchConsumerGroup,
  resetOffsets,
  fetchSchemas,
  fetchSchema,
  deserializeMessage,
} from "@/lib/api/kafka-client"
import type {
  KafkaConfigResponse,
  BrokerInfo,
  TopicInfo,
  MessageRecord,
  ConsumerGroupInfo,
  SubjectInfo,
  SchemaVersion,
  TopicDetailResponse,
  DeserializeResponse,
} from "@/lib/api/kafka-types"
import { ProduceDialog } from "@/components/kafka/produce-dialog"
import { CreateTopicDialog } from "@/components/kafka/create-topic-dialog"

type Section = "overview" | "brokers" | "topics" | "consumers" | "schemas" | string

type NavItem = {
  id: Section
  label: string
  icon: React.ReactNode
  count?: number
}

// ─────────────────── Overview ───────────────────

function OverviewContent({
  config,
  brokers,
  topics,
  consumers,
  loading,
  onSelectTopic,
  recentMessages,
}: {
  config: KafkaConfigResponse | null
  brokers: BrokerInfo[]
  topics: TopicInfo[]
  consumers: ConsumerGroupInfo[]
  loading: boolean
  onSelectTopic: (name: string) => void
  recentMessages: { topic: string; msg: MessageRecord }[]
}) {
  const totalMessages = topics.reduce((sum, t) => sum + (t.message_count ?? 0), 0)
  const laggingGroups = consumers.filter((g) => g.total_lag > 0).length
  const maxCount = Math.max(1, ...topics.map((t) => t.message_count ?? 0))
  const nonInternalTopics = topics.filter((t) => !t.internal)
  const laggingConsumers = consumers.filter((g) => g.total_lag > 0).sort((a, b) => b.total_lag - a.total_lag)

  if (loading) {
    return (
      <div className="flex-1 flex items-center justify-center">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    )
  }

  return (
    <div className="space-y-6">
      <div className="rounded-xl border bg-card p-5">
        <div className="flex items-center gap-3 mb-4">
          <div className={cn(
            "flex items-center justify-center h-10 w-10 rounded-lg",
            config?.connected ? "bg-emerald-500/10" : "bg-amber-500/10",
          )}>
            <Box className={cn("h-5 w-5", config?.connected ? "text-emerald-500" : "text-amber-500")} />
          </div>
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2">
              <h2 className="text-sm font-semibold text-foreground">Kafka Cluster</h2>
              <span className={cn(
                "inline-flex items-center gap-1.5 text-[11px] font-medium",
                config?.connected ? "text-emerald-500" : "text-amber-500",
              )}>
                <span className={cn("h-1.5 w-1.5 rounded-full", config?.connected ? "bg-emerald-500" : "bg-amber-500")} />
                {config?.connected ? "Connected" : "Disconnected"}
              </span>
            </div>
            <p className="text-[11px] text-muted-foreground font-mono truncate mt-0.5">
              {config?.config?.brokers?.join(", ") ?? "not configured"}
            </p>
          </div>
        </div>
        <div className="grid grid-cols-4 gap-4">
          {[
            { label: "Brokers", value: String(brokers.length), sub: brokers.length > 0 ? "healthy" : "none", color: "text-emerald-500" },
            { label: "Topics", value: String(nonInternalTopics.length), sub: `${totalMessages.toLocaleString()} msgs`, color: "text-blue-500" },
            { label: "Consumers", value: String(consumers.length), sub: laggingGroups > 0 ? `${laggingGroups} lagging` : "0 lagging", color: laggingGroups > 0 ? "text-amber-500" : "text-emerald-500" },
            { label: "Messages", value: totalMessages.toLocaleString(), sub: `${nonInternalTopics.length} topics`, color: "text-purple-500" },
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
        {/* Topic breakdown */}
        <div className="space-y-3">
          <h3 className="text-xs font-semibold text-foreground uppercase tracking-wider">Topics by messages</h3>
          {nonInternalTopics.length === 0 ? (
            <p className="text-xs text-muted-foreground">No topics yet</p>
          ) : (
            <div className="space-y-2">
              {nonInternalTopics
                .sort((a, b) => (b.message_count ?? 0) - (a.message_count ?? 0))
                .slice(0, 8)
                .map((t) => {
                  const count = t.message_count ?? 0
                  const pct = (count / maxCount) * 100
                  return (
                    <button
                      key={t.name}
                      className="w-full text-left group"
                      onClick={() => onSelectTopic(t.name)}
                    >
                      <div className="flex items-center justify-between mb-1">
                        <span className="text-xs font-mono text-foreground group-hover:underline truncate">{t.name}</span>
                        <span className="text-[10px] text-muted-foreground tabular-nums ml-2 shrink-0">{count.toLocaleString()}</span>
                      </div>
                      <div className="h-1.5 rounded-full bg-muted overflow-hidden">
                        <div
                          className="h-full rounded-full bg-blue-500/60 transition-all"
                          style={{ width: `${Math.max(2, pct)}%` }}
                        />
                      </div>
                    </button>
                  )
                })}
            </div>
          )}
        </div>

        {/* Right column: lagging consumers + recent activity */}
        <div className="space-y-6">
          {/* Lagging consumers */}
          {laggingConsumers.length > 0 && (
            <div className="space-y-3">
              <h3 className="text-xs font-semibold text-foreground uppercase tracking-wider">Lagging consumers</h3>
              <div className="space-y-1.5">
                {laggingConsumers.slice(0, 5).map((g) => (
                  <div key={g.group_id} className="flex items-center justify-between rounded-md border px-3 py-2">
                    <span className="text-xs font-mono text-foreground truncate">{g.group_id}</span>
                    <Badge variant="secondary" className="text-[10px] text-amber-600 bg-amber-500/10">
                      lag {g.total_lag.toLocaleString()}
                    </Badge>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Recent activity (live) */}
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
                {recentMessages.slice(-10).reverse().map((r, i) => (
                  <div
                    key={`${r.topic}-${r.msg.offset}-${i}`}
                    className="flex items-center gap-2 text-[11px] py-1 px-2 rounded hover:bg-muted/30 cursor-pointer transition-colors"
                    onClick={() => onSelectTopic(r.topic)}
                  >
                    <span className="text-muted-foreground shrink-0">{new Date(r.msg.timestamp).toLocaleTimeString()}</span>
                    <Badge variant="outline" className="text-[9px] shrink-0">{r.topic}</Badge>
                    <span className="font-mono text-muted-foreground truncate">{r.msg.key || "—"}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}

// ─────────────────── Brokers ───────────────────

function BrokersContent({ brokers, loading }: { brokers: BrokerInfo[]; loading: boolean }) {
  if (loading) return <LoadingState />
  if (!brokers.length) return <EmptySection title="No brokers found" subtitle="Check your cluster configuration" />

  return (
    <div className="space-y-4">
      <h2 className="text-lg font-semibold text-foreground">Brokers</h2>
      <div className="grid grid-cols-3 gap-4">
        {brokers.map((broker) => (
          <div key={broker.id} className="rounded-lg border bg-card p-4 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Circle className="h-2 w-2 fill-emerald-500 text-emerald-500" />
                <span className="text-sm font-semibold text-foreground">Broker {broker.id}</span>
              </div>
              {broker.rack && <Badge variant="secondary" className="text-[10px]">{broker.rack}</Badge>}
            </div>
            <div className="space-y-1 text-xs text-muted-foreground">
              <p>Host: <span className="font-mono text-foreground">{broker.host}:{broker.port}</span></p>
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

// ─────────────────── Topics ───────────────────

function TopicsContent({
  topics,
  loading,
  onSelectTopic,
  onRefresh,
  onCreateTopic,
}: {
  topics: TopicInfo[]
  loading: boolean
  onSelectTopic: (name: string) => void
  onRefresh: () => void
  onCreateTopic: () => void
}) {
  const [search, setSearch] = useState("")
  const filtered = topics.filter(
    (t) => !t.internal && (!search || t.name.toLowerCase().includes(search.toLowerCase())),
  )

  if (loading) return <LoadingState />

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-lg font-semibold text-foreground">Topics</h2>
          <p className="text-xs text-muted-foreground mt-0.5">{topics.filter((t) => !t.internal).length} topics in cluster</p>
        </div>
        <div className="flex items-center gap-2">
          <div className="flex items-center gap-2 border rounded-md px-3 py-1.5 bg-background transition-colors focus-within:ring-2 focus-within:ring-ring/50 focus-within:border-ring">
            <Search className="h-3.5 w-3.5 text-muted-foreground" />
            <input
              className="text-xs bg-transparent outline-none placeholder:text-muted-foreground w-40"
              placeholder="Search topics..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <Button variant="ghost" size="icon" className="h-8 w-8" onClick={onRefresh}>
            <RefreshCcw className="h-3.5 w-3.5" />
          </Button>
          <Button size="sm" className="h-8 gap-1.5 text-xs" onClick={onCreateTopic}>
            <Plus className="h-3.5 w-3.5" />
            Create Topic
          </Button>
        </div>
      </div>

      {filtered.length === 0 ? (
        <EmptySection title="No topics found" subtitle={search ? "Try a different search" : "Create your first topic"} />
      ) : (
        <div className="rounded-lg border overflow-hidden">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b bg-muted/30">
                {["Name", "Partitions", "Replication", "Messages", ""].map((col) => (
                  <th key={col} className="text-left px-4 py-2.5 font-medium text-muted-foreground">{col}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {filtered.map((topic) => (
                <tr
                  key={topic.name}
                  className="border-b last:border-b-0 hover:bg-muted/20 transition-colors cursor-pointer"
                  onClick={() => onSelectTopic(topic.name)}
                >
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-2">
                      <Circle className="h-2 w-2 fill-emerald-500 text-emerald-500" />
                      <span className="font-medium text-foreground">{topic.name}</span>
                    </div>
                  </td>
                  <td className="px-4 py-3 text-muted-foreground">{topic.partitions}</td>
                  <td className="px-4 py-3 text-muted-foreground">{topic.replication_factor}</td>
                  <td className="px-4 py-3 text-muted-foreground font-mono">{(topic.message_count ?? 0).toLocaleString()}</td>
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

// ─────────────────── Topic Detail ───────────────────

function TopicDetailContent({
  topicName,
  onBack,
}: {
  topicName: string
  onBack: () => void
}) {
  const [detail, setDetail] = useState<TopicDetailResponse | null>(null)
  const [messages, setMessages] = useState<MessageRecord[]>([])
  const [messagesLoading, setMessagesLoading] = useState(false)
  const [activeTab, setActiveTab] = useState<"messages" | "partitions">("messages")
  const [partition, setPartition] = useState(0)
  const [produceOpen, setProduceOpen] = useState(false)
  const [selectedMessage, setSelectedMessage] = useState<MessageRecord | null>(null)
  const [deserialized, setDeserialized] = useState<Record<string, DeserializeResponse>>({})
  const [deserializing, setDeserializing] = useState<string | null>(null)
  const eventSourceRef = useRef<EventSource | null>(null)

  // Auto-live: SSE connects automatically when viewing a topic
  useEffect(() => {
    const base = (() => {
      const env = process.env.NEXT_PUBLIC_API_BASE_URL
      if (env && env.trim().length > 0) return env
      if (typeof window !== "undefined" && window.location?.origin) return window.location.origin
      return "http://localhost:8025"
    })()

    const url = `${base}/kafka/topics/${encodeURIComponent(topicName)}/tail?partition=${partition}`
    const source = new EventSource(url)
    eventSourceRef.current = source

    source.onmessage = (event) => {
      try {
        const msg = JSON.parse(event.data) as MessageRecord
        // Insert at the beginning (newest first)
        setMessages((prev) => [msg, ...prev])
      } catch {}
    }

    return () => {
      source.close()
      eventSourceRef.current = null
    }
  }, [topicName, partition])

  const loadDetail = useCallback(async () => {
    try {
      const d = await fetchTopic(topicName)
      setDetail(d)
    } catch {}
  }, [topicName])

  const loadMessages = useCallback(async () => {
    setMessagesLoading(true)
    try {
      const msgs = await browseMessages(topicName, { partition, limit: 100, offset: -1 })
      setMessages(msgs.reverse()) // newest first
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed to load messages")
    } finally {
      setMessagesLoading(false)
    }
  }, [topicName, partition])

  useEffect(() => { loadDetail() }, [loadDetail])
  useEffect(() => { loadMessages() }, [loadMessages])

  const handleProduce = async (key: string, value: string, headers: Record<string, string>) => {
    await produceMessage(topicName, { key, value, headers })
    toast.success("Message produced")
    loadMessages()
  }

  const handleDelete = async () => {
    try {
      await deleteTopic(topicName)
      toast.success(`Deleted topic ${topicName}`)
      onBack()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed to delete topic")
    }
  }

  const handleDeserialize = async (msg: MessageRecord) => {
    const key = `${msg.partition}-${msg.offset}`
    if (!msg.raw_value) {
      toast.error("No raw value available for deserialization")
      return
    }
    setDeserializing(key)
    try {
      const result = await deserializeMessage(msg.raw_value)
      setDeserialized((prev) => ({ ...prev, [key]: result }))
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Deserialization failed")
    } finally {
      setDeserializing(null)
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <Button variant="ghost" size="sm" className="text-xs" onClick={onBack}>Back</Button>
          <div>
            <h2 className="text-lg font-semibold text-foreground font-mono">{topicName}</h2>
            <p className="text-xs text-muted-foreground mt-0.5">
              {detail?.topic?.partitions ?? "?"} partitions · {detail?.message_count?.toLocaleString() ?? "?"} messages
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Button size="sm" className="h-8 gap-1.5 text-xs" onClick={() => setProduceOpen(true)}>
            <Send className="h-3.5 w-3.5" />
            Produce
          </Button>
          <Button variant="outline" size="sm" className="h-8 gap-1.5 text-xs" onClick={() => {
            const json = JSON.stringify(messages, null, 2)
            const blob = new Blob([json], { type: "application/json" })
            const url = URL.createObjectURL(blob)
            const a = document.createElement("a")
            a.href = url
            a.download = `${topicName}-messages.json`
            a.click()
            URL.revokeObjectURL(url)
          }}>
            <Download className="h-3.5 w-3.5" />
            Export
          </Button>
          <Button variant="ghost" size="sm" className="h-8 gap-1.5 text-xs text-destructive hover:bg-destructive/10" onClick={handleDelete}>
            <Trash2 className="h-3.5 w-3.5" />
            Delete
          </Button>
        </div>
      </div>

      <div className="flex gap-1 border-b">
        {(["messages", "partitions"] as const).map((tab) => (
          <button
            key={tab}
            onClick={() => setActiveTab(tab)}
            className={cn(
              "px-3 py-1.5 text-xs font-medium border-b-2 transition-colors",
              activeTab === tab
                ? "border-foreground text-foreground"
                : "border-transparent text-muted-foreground hover:text-foreground",
            )}
          >
            {tab === "messages" ? "Messages" : "Partitions"}
          </button>
        ))}
      </div>

      {activeTab === "messages" && (
        <div className="space-y-3">
          <div className="flex items-center gap-2">
            <span className="text-xs text-muted-foreground">Partition:</span>
            <select
              className="text-xs border rounded px-2 py-1 bg-background"
              value={partition}
              onChange={(e) => setPartition(Number(e.target.value))}
            >
              {Array.from({ length: detail?.topic?.partitions ?? 1 }, (_, i) => (
                <option key={i} value={i}>{i}</option>
              ))}
            </select>
            <Button variant="ghost" size="icon" className="h-7 w-7" onClick={loadMessages}>
              <RefreshCcw className={cn("h-3.5 w-3.5", messagesLoading && "animate-spin")} />
            </Button>
            <span className="flex items-center gap-1.5 text-[11px] text-emerald-500 ml-1">
              <span className="relative flex h-2 w-2">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
                <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500" />
              </span>
              live
            </span>
            <span className="text-[11px] text-muted-foreground ml-auto">{messages.length} messages</span>
          </div>

          {messagesLoading ? (
            <LoadingState />
          ) : messages.length === 0 ? (
            <EmptySection title="No messages" subtitle="This partition is empty or no messages match" />
          ) : (
            <div className="space-y-1">
              {messages.map((msg) => (
                <div
                  key={`${msg.partition}-${msg.offset}`}
                  className={cn(
                    "rounded-lg border p-3 cursor-pointer transition-colors hover:bg-muted/20",
                    selectedMessage?.offset === msg.offset && selectedMessage?.partition === msg.partition && "border-foreground/30 bg-muted/20",
                  )}
                  onClick={() => setSelectedMessage(selectedMessage?.offset === msg.offset ? null : msg)}
                >
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-3 text-xs">
                      <Badge variant="secondary" className="text-[10px] font-mono">offset {msg.offset}</Badge>
                      {msg.key && (
                        <span className="font-mono text-muted-foreground truncate max-w-[200px]">key: {msg.key}</span>
                      )}
                      <span className="text-muted-foreground">{new Date(msg.timestamp).toLocaleTimeString()}</span>
                    </div>
                    {msg.headers && Object.keys(msg.headers).length > 0 && (
                      <Badge variant="outline" className="text-[10px]">{Object.keys(msg.headers).length} headers</Badge>
                    )}
                  </div>
                  {selectedMessage?.offset === msg.offset && selectedMessage?.partition === msg.partition ? (
                    <div className="mt-2 space-y-2">
                      {msg.headers && Object.keys(msg.headers).length > 0 && (
                        <div className="text-[11px]">
                          <p className="text-muted-foreground font-medium mb-1">Headers</p>
                          {Object.entries(msg.headers).map(([k, v]) => (
                            <div key={k} className="font-mono">
                              <span className="text-muted-foreground">{k}:</span> <span className="text-foreground">{v}</span>
                            </div>
                          ))}
                        </div>
                      )}
                      <div className="text-[11px]">
                        <div className="flex items-center gap-2 mb-1">
                          <p className="text-muted-foreground font-medium">Value</p>
                          {msg.raw_value && !deserialized[`${msg.partition}-${msg.offset}`] && (
                            <Button
                              variant="outline"
                              size="sm"
                              className="h-5 text-[10px] px-2 gap-1"
                              disabled={deserializing === `${msg.partition}-${msg.offset}`}
                              onClick={(e) => { e.stopPropagation(); handleDeserialize(msg) }}
                            >
                              {deserializing === `${msg.partition}-${msg.offset}` && <Loader2 className="h-3 w-3 animate-spin" />}
                              Deserialize
                            </Button>
                          )}
                          {deserialized[`${msg.partition}-${msg.offset}`] && (
                            <Badge variant="secondary" className="text-[10px]">
                              {deserialized[`${msg.partition}-${msg.offset}`].schema_type} (ID {deserialized[`${msg.partition}-${msg.offset}`].schema_id})
                            </Badge>
                          )}
                        </div>
                        <pre className="font-mono text-foreground bg-muted/30 rounded p-2 overflow-x-auto whitespace-pre-wrap text-[11px] max-h-[300px] overflow-y-auto">
                          {deserialized[`${msg.partition}-${msg.offset}`]
                            ? tryFormatJSON(deserialized[`${msg.partition}-${msg.offset}`].deserialized)
                            : tryFormatJSON(msg.value)}
                        </pre>
                      </div>
                    </div>
                  ) : (
                    <p className="text-[11px] text-muted-foreground font-mono mt-1 truncate">{msg.value.slice(0, 120)}{msg.value.length > 120 ? "..." : ""}</p>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {activeTab === "partitions" && detail?.topic?.partition_details && (
        <div className="rounded-lg border overflow-hidden">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b bg-muted/30">
                {["Partition", "Leader", "Replicas", "ISR", "Messages"].map((col) => (
                  <th key={col} className="text-left px-4 py-2.5 font-medium text-muted-foreground">{col}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {detail.topic.partition_details.map((p) => {
                const offsets = detail.offsets?.[String(p.id)]
                const count = offsets ? offsets[1] - offsets[0] : 0
                return (
                  <tr key={p.id} className="border-b last:border-b-0">
                    <td className="px-4 py-2.5 font-mono">{p.id}</td>
                    <td className="px-4 py-2.5 font-mono">{p.leader}</td>
                    <td className="px-4 py-2.5 font-mono text-muted-foreground">{p.replicas?.join(", ")}</td>
                    <td className="px-4 py-2.5">
                      <span className={cn("font-mono", p.isr?.length === p.replicas?.length ? "text-emerald-500" : "text-amber-500")}>
                        {p.isr?.join(", ")}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 font-mono">{count.toLocaleString()}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}

      <ProduceDialog
        open={produceOpen}
        onClose={() => setProduceOpen(false)}
        topic={topicName}
        onProduce={handleProduce}
      />
    </div>
  )
}

// ─────────────────── Consumer Groups ───────────────────

function ConsumersContent({
  consumers,
  loading,
  onRefresh,
}: {
  consumers: ConsumerGroupInfo[]
  loading: boolean
  onRefresh: () => void
}) {
  const [selectedGroup, setSelectedGroup] = useState<ConsumerGroupInfo | null>(null)
  const [detailLoading, setDetailLoading] = useState(false)
  const [resetLoading, setResetLoading] = useState(false)

  const loadGroupDetail = async (groupId: string) => {
    setDetailLoading(true)
    try {
      const group = await fetchConsumerGroup(groupId)
      setSelectedGroup(group)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed to load group")
    } finally {
      setDetailLoading(false)
    }
  }

  const handleReset = async (groupId: string, topic: string, to: "earliest" | "latest") => {
    setResetLoading(true)
    try {
      await resetOffsets(groupId, topic, to)
      toast.success(`Offsets reset to ${to} for ${topic}`)
      loadGroupDetail(groupId)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed to reset offsets")
    } finally {
      setResetLoading(false)
    }
  }

  if (loading) return <LoadingState />

  if (selectedGroup) {
    const topics = [...new Set(selectedGroup.offsets?.map((o) => o.topic) ?? [])]
    return (
      <div className="space-y-4">
        <div className="flex items-center gap-3">
          <Button variant="ghost" size="sm" className="text-xs" onClick={() => setSelectedGroup(null)}>Back</Button>
          <div>
            <h2 className="text-lg font-semibold text-foreground font-mono">{selectedGroup.group_id}</h2>
            <p className="text-xs text-muted-foreground mt-0.5">
              <Badge
                variant="secondary"
                className={cn("text-[10px] mr-2", selectedGroup.state === "Stable" ? "text-emerald-600 bg-emerald-500/10" : "text-amber-600 bg-amber-500/10")}
              >
                {selectedGroup.state || "Unknown"}
              </Badge>
              {selectedGroup.members?.length ?? 0} members · lag {selectedGroup.total_lag?.toLocaleString() ?? 0}
            </p>
          </div>
        </div>

        {selectedGroup.members && selectedGroup.members.length > 0 && (
          <div className="space-y-2">
            <h3 className="text-xs font-semibold text-foreground">Members</h3>
            <div className="rounded-lg border overflow-hidden">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b bg-muted/30">
                    {["Client ID", "Host", "Member ID"].map((col) => (
                      <th key={col} className="text-left px-4 py-2 font-medium text-muted-foreground">{col}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {selectedGroup.members.map((m) => (
                    <tr key={m.member_id} className="border-b last:border-b-0">
                      <td className="px-4 py-2 font-mono text-foreground">{m.client_id}</td>
                      <td className="px-4 py-2 font-mono text-muted-foreground">{m.client_host}</td>
                      <td className="px-4 py-2 font-mono text-muted-foreground truncate max-w-[200px]">{m.member_id}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {selectedGroup.offsets && selectedGroup.offsets.length > 0 && (
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold text-foreground">Offsets & Lag</h3>
              {topics.length > 0 && (
                <div className="flex items-center gap-1">
                  {topics.map((topic) => (
                    <div key={topic} className="flex items-center gap-1">
                      <Button
                        variant="ghost"
                        size="sm"
                        className="h-6 text-[10px] gap-1"
                        disabled={resetLoading}
                        onClick={() => handleReset(selectedGroup.group_id, topic, "earliest")}
                      >
                        <RotateCcw className="h-3 w-3" /> Reset earliest
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        className="h-6 text-[10px] gap-1"
                        disabled={resetLoading}
                        onClick={() => handleReset(selectedGroup.group_id, topic, "latest")}
                      >
                        <RotateCcw className="h-3 w-3" /> Reset latest
                      </Button>
                    </div>
                  ))}
                </div>
              )}
            </div>
            <div className="rounded-lg border overflow-hidden">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b bg-muted/30">
                    {["Topic", "Partition", "Current", "End", "Lag"].map((col) => (
                      <th key={col} className="text-left px-4 py-2 font-medium text-muted-foreground">{col}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {selectedGroup.offsets.map((o) => (
                    <tr key={`${o.topic}-${o.partition}`} className="border-b last:border-b-0">
                      <td className="px-4 py-2 font-mono text-foreground">{o.topic}</td>
                      <td className="px-4 py-2 font-mono text-muted-foreground">{o.partition}</td>
                      <td className="px-4 py-2 font-mono text-muted-foreground">{o.current_offset.toLocaleString()}</td>
                      <td className="px-4 py-2 font-mono text-muted-foreground">{o.log_end_offset.toLocaleString()}</td>
                      <td className="px-4 py-2">
                        <span className={cn("font-mono font-medium", o.lag > 100 ? "text-amber-500" : o.lag > 0 ? "text-foreground" : "text-emerald-500")}>
                          {o.lag.toLocaleString()}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    )
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-semibold text-foreground">Consumer Groups</h2>
        <Button variant="ghost" size="icon" className="h-8 w-8" onClick={onRefresh}>
          <RefreshCcw className="h-3.5 w-3.5" />
        </Button>
      </div>

      {consumers.length === 0 ? (
        <EmptySection title="No consumer groups" subtitle="No active consumer groups found in the cluster" />
      ) : (
        <div className="rounded-lg border overflow-hidden">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b bg-muted/30">
                {["Group ID", "State", "Members", "Total Lag"].map((col) => (
                  <th key={col} className="text-left px-4 py-2.5 font-medium text-muted-foreground">{col}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {consumers.map((group) => (
                <tr
                  key={group.group_id}
                  className="border-b last:border-b-0 hover:bg-muted/20 transition-colors cursor-pointer"
                  onClick={() => loadGroupDetail(group.group_id)}
                >
                  <td className="px-4 py-3 font-medium text-foreground font-mono">{group.group_id}</td>
                  <td className="px-4 py-3">
                    <Badge
                      variant="secondary"
                      className={cn("text-[10px]", group.state === "Stable" ? "text-emerald-600 bg-emerald-500/10" : "text-amber-600 bg-amber-500/10")}
                    >
                      {group.state || "Unknown"}
                    </Badge>
                  </td>
                  <td className="px-4 py-3 text-muted-foreground">{group.members?.length ?? 0}</td>
                  <td className="px-4 py-3">
                    <span className={cn("font-mono", (group.total_lag ?? 0) > 100 ? "text-amber-500" : "text-muted-foreground")}>
                      {(group.total_lag ?? 0).toLocaleString()}
                    </span>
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

// ─────────────────── Schema Registry ───────────────────

function SchemasContent({ onRefresh }: { onRefresh: () => void }) {
  const [subjects, setSubjects] = useState<SubjectInfo[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [selectedSchema, setSelectedSchema] = useState<SchemaVersion | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const data = await fetchSchemas()
      setSubjects(data)
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load schemas")
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { load() }, [load])

  const viewSchema = async (subject: string) => {
    try {
      const sv = await fetchSchema(subject, "latest")
      setSelectedSchema(sv)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed to load schema")
    }
  }

  if (loading) return <LoadingState />
  if (error) return <ErrorSection message={error} onRetry={load} />

  if (selectedSchema) {
    return (
      <div className="space-y-4">
        <div className="flex items-center gap-3">
          <Button variant="ghost" size="sm" className="text-xs" onClick={() => setSelectedSchema(null)}>Back</Button>
          <div>
            <h2 className="text-lg font-semibold text-foreground font-mono">{selectedSchema.subject}</h2>
            <p className="text-xs text-muted-foreground mt-0.5">
              Version {selectedSchema.version} · ID {selectedSchema.id} · {selectedSchema.schemaType || "AVRO"}
            </p>
          </div>
        </div>
        <pre className="font-mono text-xs bg-muted/30 rounded-lg border p-4 overflow-x-auto whitespace-pre-wrap max-h-[500px] overflow-y-auto">
          {tryFormatJSON(selectedSchema.schema)}
        </pre>
      </div>
    )
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-semibold text-foreground">Schema Registry</h2>
        <Button variant="ghost" size="icon" className="h-8 w-8" onClick={load}>
          <RefreshCcw className="h-3.5 w-3.5" />
        </Button>
      </div>

      {subjects.length === 0 ? (
        <EmptySection title="No schemas" subtitle="Schema Registry is empty or not configured" />
      ) : (
        <div className="rounded-lg border overflow-hidden">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b bg-muted/30">
                {["Subject", "Versions"].map((col) => (
                  <th key={col} className="text-left px-4 py-2.5 font-medium text-muted-foreground">{col}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {subjects.map((s) => (
                <tr
                  key={s.subject}
                  className="border-b last:border-b-0 hover:bg-muted/20 transition-colors cursor-pointer"
                  onClick={() => viewSchema(s.subject)}
                >
                  <td className="px-4 py-3 font-medium text-foreground font-mono">{s.subject}</td>
                  <td className="px-4 py-3 text-muted-foreground">{s.versions?.length ?? 0}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}

// ─────────────────── Shared ───────────────────

function LoadingState() {
  return (
    <div className="flex-1 flex items-center justify-center py-12">
      <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
    </div>
  )
}

function EmptySection({ title, subtitle }: { title: string; subtitle: string }) {
  return (
    <div className="flex flex-col items-center justify-center py-12 text-center">
      <p className="text-sm font-medium text-foreground">{title}</p>
      <p className="text-xs text-muted-foreground mt-1">{subtitle}</p>
    </div>
  )
}

function ErrorSection({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div className="flex flex-col items-center justify-center py-12 text-center gap-3">
      <AlertCircle className="h-6 w-6 text-destructive" />
      <p className="text-xs text-destructive max-w-md">{message}</p>
      <Button variant="ghost" size="sm" className="text-xs" onClick={onRetry}>Retry</Button>
    </div>
  )
}

function tryFormatJSON(str: string): string {
  try {
    return JSON.stringify(JSON.parse(str), null, 2)
  } catch {
    return str
  }
}

// ─────────────────── Main Page ───────────────────

export default function KafkaPage() {
  const { soundEnabled } = useSoundSetting()
  const { playTick } = useSound(soundEnabled)
  const [activeSection, setActiveSection] = useState<Section>("overview")
  const [expandedItems, setExpandedItems] = useState<Set<string>>(new Set(["topics"]))

  // Data state
  const [config, setConfig] = useState<KafkaConfigResponse | null>(null)
  const [brokers, setBrokers] = useState<BrokerInfo[]>([])
  const [topics, setTopics] = useState<TopicInfo[]>([])
  const [consumers, setConsumers] = useState<ConsumerGroupInfo[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  // Unread indicators: topics with new messages since last viewed
  const [unreadTopics, setUnreadTopics] = useState<Set<string>>(new Set())
  // Recent messages for overview live activity
  const [recentMessages, setRecentMessages] = useState<{ topic: string; msg: MessageRecord }[]>([])
  const activeSectionRef = useRef(activeSection)
  activeSectionRef.current = activeSection

  // Dialogs
  const [createTopicOpen, setCreateTopicOpen] = useState(false)

  const loadAll = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const [cfgRes, brokersRes, topicsRes, consumersRes] = await Promise.allSettled([
        fetchKafkaConfig(),
        fetchBrokers(),
        fetchTopics(),
        fetchConsumerGroups(),
      ])
      if (cfgRes.status === "fulfilled") setConfig(cfgRes.value)
      if (brokersRes.status === "fulfilled") setBrokers(brokersRes.value)
      if (topicsRes.status === "fulfilled") setTopics(topicsRes.value)
      if (consumersRes.status === "fulfilled") setConsumers(consumersRes.value)
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to connect to Kafka")
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { loadAll() }, [loadAll])

  // Global SSE: listen to the main /events endpoint for kafka events
  // This tracks new messages across ALL topics for the unread indicator
  useEffect(() => {
    const base = (() => {
      const env = process.env.NEXT_PUBLIC_API_BASE_URL
      if (env && env.trim().length > 0) return env
      if (typeof window !== "undefined" && window.location?.origin) return window.location.origin
      return "http://localhost:8025"
    })()

    const source = new EventSource(`${base}/events`)
    source.onmessage = (event) => {
      try {
        const data = JSON.parse(event.data)
        if ((data.type === "kafka.message.produced" || data.type === "kafka.message.received") && data.payload?.topic) {
          const topic = data.payload.topic as string
          const currentSection = activeSectionRef.current
          if (currentSection !== `topic:${topic}`) {
            setUnreadTopics((prev) => new Set(prev).add(topic))
          }
          const msg: MessageRecord = {
            partition: 0,
            offset: 0,
            key: (data.payload.key as string) ?? "",
            value: "",
            timestamp: data.timestamp ?? new Date().toISOString(),
          }
          setRecentMessages((prev) => [...prev.slice(-49), { topic, msg }])
          playTick()
        }
      } catch {}
    }
    return () => source.close()
  }, [playTick])

  // Clear unread when navigating to a topic
  useEffect(() => {
    if (activeSection.startsWith("topic:")) {
      const topicName = activeSection.replace("topic:", "")
      setUnreadTopics((prev) => {
        const next = new Set(prev)
        next.delete(topicName)
        return next
      })
    }
  }, [activeSection])

  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null
      const isEditable =
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.isContentEditable ||
          target.closest("input, textarea, [contenteditable='true']"))
      if (event.metaKey || event.ctrlKey || isEditable) return

      const key = event.key.toLowerCase()
      switch (key) {
        case "r":
          event.preventDefault()
          loadAll()
          break
        case "n":
          event.preventDefault()
          setCreateTopicOpen(true)
          break
        case "escape":
          event.preventDefault()
          if (activeSection.startsWith("topic:")) {
            setActiveSection("topics")
          }
          break
      }
    }
    window.addEventListener("keydown", handler)
    return () => { window.removeEventListener("keydown", handler) }
  }, [activeSection, loadAll])

  const handleCreateTopic = async (name: string, partitions: number, replicationFactor: number) => {
    await createTopic({ name, partitions, replication_factor: replicationFactor })
    toast.success(`Created topic ${name}`)
    loadAll()
  }

  const toggleExpand = (id: string) => {
    setExpandedItems((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const SIDEBAR_ITEMS: NavItem[] = [
    { id: "overview", label: "Overview", icon: <Layers className="h-4 w-4" /> },
    { id: "brokers", label: "Brokers", icon: <Server className="h-4 w-4" />, count: brokers.length },
    { id: "topics", label: "Topics", icon: <BarChart3 className="h-4 w-4" />, count: topics.filter((t) => !t.internal).length },
    { id: "consumers", label: "Consumer Groups", icon: <Users className="h-4 w-4" />, count: consumers.length },
    { id: "schemas", label: "Schema Registry", icon: <FileText className="h-4 w-4" /> },
  ]

  const nonInternalTopics = topics.filter((t) => !t.internal)

  const renderContent = () => {
    if (activeSection.startsWith("topic:")) {
      const topicName = activeSection.replace("topic:", "")
      return <TopicDetailContent topicName={topicName} onBack={() => setActiveSection("topics")} />
    }
    switch (activeSection) {
      case "overview":
        return (
          <OverviewContent
            config={config}
            brokers={brokers}
            topics={topics}
            consumers={consumers}
            loading={loading}
            onSelectTopic={(name) => setActiveSection(`topic:${name}`)}
            recentMessages={recentMessages}
          />
        )
      case "brokers":
        return <BrokersContent brokers={brokers} loading={loading} />
      case "topics":
        return (
          <TopicsContent
            topics={topics}
            loading={loading}
            onSelectTopic={(name) => setActiveSection(`topic:${name}`)}
            onRefresh={loadAll}
            onCreateTopic={() => setCreateTopicOpen(true)}
          />
        )
      case "consumers":
        return <ConsumersContent consumers={consumers} loading={loading} onRefresh={loadAll} />
      case "schemas":
        return <SchemasContent onRefresh={loadAll} />
      default:
        return (
          <OverviewContent
            config={config}
            brokers={brokers}
            topics={topics}
            consumers={consumers}
            loading={loading}
            onSelectTopic={(name) => setActiveSection(`topic:${name}`)}
            recentMessages={recentMessages}
          />
        )
    }
  }

  return (
    <div className="flex flex-1 overflow-hidden">
      {/* Sidebar */}
      <aside className="w-56 border-r border-border bg-background flex flex-col">
        <div className="px-3 pt-3 pb-2">
          <div className="flex items-center gap-2 px-2">
            <Box className="h-4 w-4 text-orange-500" />
            <span className="text-xs font-semibold text-foreground">Kafka</span>
            <span className={cn(
              "ml-auto inline-flex items-center gap-1.5 text-[10px]",
              config?.connected ? "text-emerald-500" : "text-muted-foreground",
            )}>
              <span className={cn("h-1.5 w-1.5 rounded-full", config?.connected ? "bg-emerald-500" : "bg-muted-foreground/40")} />
              {config?.connected ? "Live" : "Off"}
            </span>
          </div>
        </div>

        <nav className="flex-1 overflow-y-auto py-2">
          {SIDEBAR_ITEMS.map((item) => (
            <div key={item.id}>
              <button
                onClick={() => {
                  setActiveSection(item.id)
                  if (item.id === "topics") toggleExpand("topics")
                }}
                className={cn(
                  "w-full flex items-center gap-2 px-3 py-1.5 text-xs select-none transition-colors",
                  activeSection === item.id || (item.id === "topics" && activeSection.startsWith("topic:"))
                    ? "text-foreground bg-muted/50 font-medium"
                    : "text-muted-foreground hover:text-foreground hover:bg-muted/30",
                )}
              >
                <span className="text-muted-foreground">{item.icon}</span>
                <span className="flex-1 text-left">{item.label}</span>
                {item.count !== undefined && (
                  <span className="text-[10px] text-muted-foreground tabular-nums">{item.count}</span>
                )}
                {item.id === "topics" && nonInternalTopics.length > 0 && (
                  <ChevronRight className={cn("h-3 w-3 text-muted-foreground transition-transform", expandedItems.has("topics") && "rotate-90")} />
                )}
              </button>

              {item.id === "topics" && expandedItems.has("topics") && nonInternalTopics.length > 0 && (
                <div className="ml-4 border-l border-border/50">
                  {nonInternalTopics.slice(0, 20).map((topic) => (
                    <button
                      key={topic.name}
                      onClick={() => setActiveSection(`topic:${topic.name}`)}
                      className={cn(
                        "w-full flex items-center gap-2 pl-4 pr-3 py-1 text-[11px] select-none transition-colors",
                        activeSection === `topic:${topic.name}`
                          ? "text-foreground font-medium"
                          : "text-muted-foreground hover:text-foreground",
                      )}
                    >
                      <span className="font-mono truncate flex-1 text-left">{topic.name}</span>
                      {unreadTopics.has(topic.name) && (
                        <span className="flex h-2 w-2 shrink-0">
                          <span className="animate-ping absolute inline-flex h-2 w-2 rounded-full bg-blue-400 opacity-75" />
                          <span className="relative inline-flex rounded-full h-2 w-2 bg-blue-500" />
                        </span>
                      )}
                    </button>
                  ))}
                  {nonInternalTopics.length > 20 && (
                    <p className="pl-4 py-1 text-[10px] text-muted-foreground">+{nonInternalTopics.length - 20} more</p>
                  )}
                </div>
              )}
            </div>
          ))}
        </nav>

        <div className="p-3 border-t border-border">
          <Button variant="ghost" size="sm" className="w-full text-xs gap-1.5 h-7" onClick={loadAll}>
            <RefreshCcw className={cn("h-3 w-3", loading && "animate-spin")} />
            Refresh
          </Button>
        </div>
      </aside>

      {/* Main content */}
      <main className="flex-1 overflow-y-auto p-6">
        {error && !loading ? (
          <ErrorSection message={error} onRetry={loadAll} />
        ) : (
          renderContent()
        )}
      </main>

      <CreateTopicDialog
        open={createTopicOpen}
        onClose={() => setCreateTopicOpen(false)}
        onCreate={handleCreateTopic}
      />
    </div>
  )
}
