"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import {
  Mail,
  Box,
  ArrowRight,
  Activity,
  Inbox,
  Server,
  Network,
  BarChart3,
  MessageSquare,
  Layers,
  Webhook,
  Database,
  Radio,
  Key,
  Globe,
  Send,
} from "lucide-react"
import { fetchHealth } from "@/lib/api/client"
import type { HealthResponse } from "@/lib/api/types"
import { getAppVersion } from "@/lib/app-version"
import { cn } from "@/lib/utils"

type ModuleCardProps = {
  href: string
  icon: React.ReactNode
  title: string
  subtitle: string
  stats?: { label: string; value: string; icon?: React.ReactNode }[]
  accentColor: string
  available: boolean
  tag?: string
}

function ModuleCard({ href, icon, title, subtitle, stats, accentColor, available, tag }: ModuleCardProps) {
  const content = (
    <div
      className={cn(
        "group relative flex flex-col gap-3 rounded-xl border bg-card p-4 transition-all duration-200",
        available
          ? "hover:border-foreground/20 hover:shadow-md cursor-pointer"
          : "opacity-60 cursor-default",
      )}
    >
      {tag && (
        <span className="absolute top-3 right-3 text-[10px] font-medium uppercase tracking-wider text-muted-foreground bg-muted px-1.5 py-0.5 rounded-full">
          {tag}
        </span>
      )}

      <div className="flex items-start gap-3">
        <div
          className={cn(
            "flex items-center justify-center h-10 w-10 rounded-lg shrink-0 transition-colors",
            accentColor,
          )}
        >
          {icon}
        </div>
        <div className="flex-1 min-w-0">
          <h2 className="text-sm font-semibold text-foreground">{title}</h2>
          <p className="text-[11px] text-muted-foreground mt-0.5 leading-tight">{subtitle}</p>
        </div>
      </div>

      {stats && stats.length > 0 && (
        <div className="grid grid-cols-2 gap-x-3 gap-y-2">
          {stats.map((stat) => (
            <div key={stat.label} className="flex items-center gap-1.5 min-w-0">
              {stat.icon && <span className="text-muted-foreground shrink-0">{stat.icon}</span>}
              <div className="min-w-0">
                <p className="text-xs font-semibold text-foreground leading-none truncate">{stat.value}</p>
                <p className="text-[10px] text-muted-foreground mt-0.5">{stat.label}</p>
              </div>
            </div>
          ))}
        </div>
      )}

      {available && (
        <div className="flex items-center gap-1 text-xs text-muted-foreground group-hover:text-foreground transition-colors mt-auto">
          <span>Open</span>
          <ArrowRight className="h-3 w-3 transition-transform group-hover:translate-x-0.5" />
        </div>
      )}
    </div>
  )

  if (!available) return content
  return <Link href={href} draggable={false}>{content}</Link>
}

export default function HomePage() {
  const appVersion = getAppVersion()
  const [health, setHealth] = useState<HealthResponse | null>(null)
  const [kafkaStatus, setKafkaStatus] = useState<{ connected: boolean; topics: number; consumers: number } | null>(null)
  const [redisStatus, setRedisStatus] = useState<{ connected: boolean; keys: number; version: string } | null>(null)
  const [webhookStatus, setWebhookStatus] = useState<{ total: number; forwarding: boolean } | null>(null)

  useEffect(() => {
    fetchHealth().then(setHealth).catch(() => {})
    // Fetch kafka status
    fetch(resolveApiBase() + "/kafka/config", { cache: "no-store" })
      .then((r) => r.json())
      .then(async (cfg: { connected: boolean }) => {
        if (!cfg.connected) {
          setKafkaStatus({ connected: false, topics: 0, consumers: 0 })
          return
        }
        const [topicsRes, consumersRes] = await Promise.allSettled([
          fetch(resolveApiBase() + "/kafka/topics", { cache: "no-store" }).then((r) => r.json()),
          fetch(resolveApiBase() + "/kafka/consumers", { cache: "no-store" }).then((r) => r.json()),
        ])
        setKafkaStatus({
          connected: true,
          topics: topicsRes.status === "fulfilled" ? (topicsRes.value.topics?.length ?? 0) : 0,
          consumers: consumersRes.status === "fulfilled" ? (consumersRes.value.groups?.length ?? 0) : 0,
        })
      })
      .catch(() => setKafkaStatus({ connected: false, topics: 0, consumers: 0 }))

    // Fetch redis status
    fetch(resolveApiBase() + "/redis/config", { cache: "no-store" })
      .then((r) => r.json())
      .then(async (cfg: { connected: boolean }) => {
        if (!cfg.connected) {
          setRedisStatus({ connected: false, keys: 0, version: "—" })
          return
        }
        const infoRes = await fetch(resolveApiBase() + "/redis/info", { cache: "no-store" }).then((r) => r.json())
        setRedisStatus({
          connected: true,
          keys: infoRes.keys ?? 0,
          version: infoRes.info?.version ?? "—",
        })
      })
      .catch(() => setRedisStatus({ connected: false, keys: 0, version: "—" }))

    // Fetch webhook status
    fetch(resolveApiBase() + "/webhook/config", { cache: "no-store" })
      .then((r) => r.json())
      .then((data: { config: { forward: { enabled: boolean } }; metrics: { total_requests: number } }) => {
        setWebhookStatus({
          total: data.metrics?.total_requests ?? 0,
          forwarding: data.config?.forward?.enabled ?? false,
        })
      })
      .catch(() => setWebhookStatus({ total: 0, forwarding: false }))
  }, [])

  function resolveApiBase() {
    const env = process.env.NEXT_PUBLIC_API_BASE_URL
    if (env && env.trim().length > 0) return env
    if (typeof window !== "undefined" && window.location?.origin) return window.location.origin
    return "http://localhost:8025"
  }

  const smtpOnline = health?.smtp?.status === "listening"
  const emailCount = health?.emails?.total ?? 0
  const totalSize = health?.emails?.total_bytes ?? 0
  const sizeLabel = totalSize > 1024 * 1024
    ? `${(totalSize / (1024 * 1024)).toFixed(1)} MB`
    : totalSize > 1024
      ? `${(totalSize / 1024).toFixed(0)} KB`
      : `${totalSize} B`

  return (
    <div className="flex-1 flex flex-col">
      <div className="flex-1 flex items-center justify-center p-8">
        <div className="w-full max-w-5xl space-y-8">
          <div className="text-center space-y-2">
            <h1 className="text-2xl font-bold text-foreground tracking-tight">
              where messages go to rest
            </h1>
            <p className="text-sm text-muted-foreground max-w-md mx-auto">
              Capture, inspect, and debug messages across protocols. Pick a module to get started.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
            <ModuleCard
              href="/emails"
              icon={<Mail className="h-5 w-5 text-blue-500" />}
              title="Email Inbox"
              subtitle="SMTP sink for local development"
              accentColor="bg-blue-500/10"
              available={true}
              stats={[
                {
                  label: "Status",
                  value: smtpOnline ? "Online" : "Offline",
                  icon: <Activity className={cn("h-3.5 w-3.5", smtpOnline ? "text-emerald-500" : "text-amber-500")} />,
                },
                {
                  label: "Captured",
                  value: `${emailCount} emails`,
                  icon: <Inbox className="h-3.5 w-3.5" />,
                },
                {
                  label: "Storage",
                  value: sizeLabel,
                  icon: <Server className="h-3.5 w-3.5" />,
                },
                {
                  label: "SMTP",
                  value: health?.smtp?.addr ?? ":1025",
                  icon: <Network className="h-3.5 w-3.5" />,
                },
              ]}
            />

            <ModuleCard
              href="/kafka"
              icon={<Box className="h-5 w-5 text-orange-500" />}
              title="Kafka"
              subtitle="Topics, consumers, and messages"
              accentColor="bg-orange-500/10"
              available={true}
              tag="new"
              stats={[
                {
                  label: "Status",
                  value: kafkaStatus?.connected ? "Connected" : "Offline",
                  icon: <Activity className={cn("h-3.5 w-3.5", kafkaStatus?.connected ? "text-emerald-500" : "text-amber-500")} />,
                },
                {
                  label: "Topics",
                  value: kafkaStatus ? String(kafkaStatus.topics) : "—",
                  icon: <BarChart3 className="h-3.5 w-3.5" />,
                },
                {
                  label: "Consumers",
                  value: kafkaStatus ? String(kafkaStatus.consumers) : "—",
                  icon: <Webhook className="h-3.5 w-3.5" />,
                },
                {
                  label: "Broker",
                  value: "localhost:9092",
                  icon: <Server className="h-3.5 w-3.5" />,
                },
              ]}
            />

            <ModuleCard
              href="/redis"
              icon={<Database className="h-5 w-5 text-red-500" />}
              title="Redis"
              subtitle="Pub/Sub channels and keys"
              accentColor="bg-red-500/10"
              available={true}
              tag="new"
              stats={[
                {
                  label: "Status",
                  value: redisStatus?.connected ? "Connected" : "Offline",
                  icon: <Activity className={cn("h-3.5 w-3.5", redisStatus?.connected ? "text-emerald-500" : "text-amber-500")} />,
                },
                {
                  label: "Version",
                  value: redisStatus?.version ?? "—",
                  icon: <Server className="h-3.5 w-3.5" />,
                },
                {
                  label: "Keys",
                  value: redisStatus ? String(redisStatus.keys) : "—",
                  icon: <Key className="h-3.5 w-3.5" />,
                },
                {
                  label: "Server",
                  value: "localhost:6379",
                  icon: <Network className="h-3.5 w-3.5" />,
                },
              ]}
            />

            <ModuleCard
              href="/webhooks"
              icon={<Globe className="h-5 w-5 text-violet-500" />}
              title="Webhooks"
              subtitle="Capture, inspect, and replay HTTP requests"
              accentColor="bg-violet-500/10"
              available={true}
              tag="new"
              stats={[
                {
                  label: "Status",
                  value: "Listening",
                  icon: <Activity className="h-3.5 w-3.5 text-emerald-500" />,
                },
                {
                  label: "Captured",
                  value: webhookStatus ? String(webhookStatus.total) : "0",
                  icon: <Inbox className="h-3.5 w-3.5" />,
                },
                {
                  label: "Forward",
                  value: webhookStatus?.forwarding ? "On" : "Off",
                  icon: <Send className="h-3.5 w-3.5" />,
                },
                {
                  label: "Endpoint",
                  value: "/webhooks/*",
                  icon: <Globe className="h-3.5 w-3.5" />,
                },
              ]}
            />
          </div>

          <p className="text-center text-[11px] text-muted-foreground/60">
            deadLetter {health?.version ?? appVersion}
          </p>
        </div>
      </div>
    </div>
  )
}
