"use client"

import { memo, useEffect, useMemo, useState } from "react"
import Link from "next/link"
import {
  Mail,
  Box,
  ArrowUpRight,
  Inbox,
  Webhook,
  Database,
  Globe,
  Send,
  Server,
  Key,
  BarChart3,
} from "lucide-react"
import { fetchHealth, getApiBaseUrl } from "@/lib/api/client"
import type { HealthResponse } from "@/lib/api/types"
import { getAppVersion } from "@/lib/app-version"
import { cn } from "@/lib/utils"

type ModuleStatus = "ok" | "warn" | "err" | "idle"

type Stat = { label: string; value: string }

type ModuleCardProps = {
  href: string
  icon: React.ReactNode
  title: string
  subtitle: string
  stats: Stat[]
  status: ModuleStatus
  statusLabel: string
  tag?: string
}

const StatCellSkeleton = memo(function StatCellSkeleton() {
  return (
    <div className="min-w-0 space-y-1">
      <div className="h-3 w-16 rounded-sm bg-muted animate-pulse" />
      <div className="h-2.5 w-10 rounded-sm bg-muted/70 animate-pulse" />
    </div>
  )
})

const ModuleCard = memo(function ModuleCard({
  href,
  icon,
  title,
  subtitle,
  stats,
  status,
  statusLabel,
  tag,
  loading,
}: ModuleCardProps & { loading?: boolean }) {
  const statusClass =
    status === "ok" ? "pill-ok" : status === "warn" ? "pill-warn" : status === "err" ? "pill-err" : ""

  return (
    <Link
      href={href}
      draggable={false}
      className="group hairline lift relative flex h-full flex-col gap-4 overflow-hidden rounded-[var(--radius)] bg-card/90 p-4 backdrop-blur-[2px] hover:!border-[var(--accent-red-border)] hover:shadow-[0_12px_40px_-18px_rgba(239,68,68,0.45)]"
    >
      {/* corner red glow on hover */}
      <div className="pointer-events-none absolute -right-14 -top-14 h-28 w-28 rounded-full bg-[var(--accent-red)] opacity-0 blur-2xl transition-opacity duration-500 group-hover:opacity-20" />
      <div className="flex items-start gap-3">
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] border border-[var(--line)] bg-[var(--elev-2)] text-foreground/80 transition-all duration-300 group-hover:border-[var(--accent-red-border)] group-hover:bg-[var(--accent-red-bg)] group-hover:text-[var(--accent-red)] group-hover:scale-[1.05]">
          {icon}
        </div>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-1.5">
            <h2 className="text-[13px] font-semibold tracking-tight">{title}</h2>
            {tag && <span className="pill pill-new !text-[9px] !px-1.5">{tag}</span>}
          </div>
          <p className="mt-0.5 text-[11px] leading-tight text-muted-foreground">{subtitle}</p>
        </div>
        <ArrowUpRight className="h-3.5 w-3.5 text-muted-foreground transition-all duration-300 group-hover:-translate-y-[3px] group-hover:translate-x-[3px] group-hover:scale-110 group-hover:text-[var(--accent-red)]" />
      </div>

      <div className="grid flex-1 grid-cols-2 content-start gap-x-3 gap-y-2.5">
        {loading
          ? Array.from({ length: 4 }).map((_, i) => <StatCellSkeleton key={i} />)
          : stats.map((s) => (
              <div key={s.label} className="min-w-0">
                <p className="mono text-[11px] font-semibold truncate">{s.value}</p>
                <p className="mt-0.5 text-[10px] uppercase tracking-wider text-muted-foreground">{s.label}</p>
              </div>
            ))}
      </div>

      <div className="flex items-center justify-between border-t border-[var(--line)] pt-2.5">
        <span className={cn("pill !text-[10px] transition-all duration-200", statusClass)}>
          <span className="relative flex h-1.5 w-1.5 items-center justify-center">
            <span
              className={cn(
                "absolute inset-0 rounded-full",
                status === "ok" && "bg-[var(--status-ok)] animate-ping opacity-60",
              )}
            />
            <span
              className={cn(
                "relative h-1.5 w-1.5 rounded-full",
                status === "ok" && "bg-[var(--status-ok)]",
                status === "warn" && "bg-[var(--status-warn)]",
                status === "err" && "bg-[var(--status-err)]",
                status === "idle" && "bg-muted-foreground/50",
              )}
            />
          </span>
          {statusLabel}
        </span>
        <span className="text-[10px] text-muted-foreground opacity-0 -translate-x-1 transition-all duration-200 group-hover:opacity-100 group-hover:translate-x-0">
          open →
        </span>
      </div>
    </Link>
  )
})

function formatBytes(n: number): string {
  if (!n) return "0 B"
  if (n >= 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(1)} MB`
  if (n >= 1024) return `${(n / 1024).toFixed(0)} KB`
  return `${n} B`
}

type KafkaStatus = { connected: boolean; topics: number; consumers: number } | null
type RedisStatus = { connected: boolean; keys: number; version: string } | null
type WebhookStatus = { total: number; forwarding: boolean; listening: boolean } | null

export default function HomePage() {
  const appVersion = getAppVersion()
  const [health, setHealth] = useState<HealthResponse | null>(null)
  const [kafkaStatus, setKafkaStatus] = useState<KafkaStatus>(null)
  const [redisStatus, setRedisStatus] = useState<RedisStatus>(null)
  const [webhookStatus, setWebhookStatus] = useState<WebhookStatus>(null)
  const [loadErr, setLoadErr] = useState<string | null>(null)

  useEffect(() => {
    const ctrl = new AbortController()
    const base = getApiBaseUrl()
    const json = (path: string) =>
      fetch(`${base}${path}`, { cache: "no-store", signal: ctrl.signal })
        .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`${path} ${r.status}`))))

    let errored = 0
    const tag = () => (errored++, null)

    Promise.allSettled([
      fetchHealth().then(setHealth).catch(() => tag()),
      json("/kafka/config")
        .then(async (cfg: { connected: boolean }) => {
          if (!cfg.connected) return setKafkaStatus({ connected: false, topics: 0, consumers: 0 })
          const [t, c] = await Promise.allSettled([json("/kafka/topics"), json("/kafka/consumers")])
          setKafkaStatus({
            connected: true,
            topics: t.status === "fulfilled" ? t.value.topics?.length ?? 0 : 0,
            consumers: c.status === "fulfilled" ? c.value.groups?.length ?? 0 : 0,
          })
        })
        .catch(() => setKafkaStatus({ connected: false, topics: 0, consumers: 0 })),
      json("/redis/config")
        .then(async (cfg: { connected: boolean }) => {
          if (!cfg.connected) return setRedisStatus({ connected: false, keys: 0, version: "—" })
          const info = await json("/redis/info").catch(() => ({} as any))
          setRedisStatus({
            connected: true,
            keys: info.keys ?? 0,
            version: info.info?.version ?? "—",
          })
        })
        .catch(() => setRedisStatus({ connected: false, keys: 0, version: "—" })),
      json("/webhook/config")
        .then((d: { config?: { forward?: { enabled?: boolean } }; metrics?: { total_requests?: number } }) => {
          setWebhookStatus({
            total: d.metrics?.total_requests ?? 0,
            forwarding: d.config?.forward?.enabled ?? false,
            listening: true,
          })
        })
        .catch(() => setWebhookStatus({ total: 0, forwarding: false, listening: false })),
    ]).then(() => {
      if (errored === 4) setLoadErr("Unable to reach the deadLetter API. Is the server running?")
    })

    return () => ctrl.abort()
  }, [])

  const emailCard = useMemo<ModuleCardProps>(() => {
    const smtpOk = health?.smtp?.status === "listening"
    return {
      href: "/emails",
      icon: <Mail className="h-4 w-4" />,
      title: "Email Inbox",
      subtitle: "SMTP sink for local development",
      status: smtpOk ? "ok" : "warn",
      statusLabel: smtpOk ? "listening" : "offline",
      stats: [
        { label: "Captured", value: String(health?.metrics?.total_emails ?? 0) },
        { label: "Storage", value: formatBytes(health?.metrics?.total_bytes ?? 0) },
        { label: "SMTP", value: health?.smtp?.addr ?? ":1025" },
        { label: "HTTP", value: health?.http?.addr ?? ":8025" },
      ],
    }
  }, [health])

  const kafkaCard = useMemo<ModuleCardProps>(() => ({
    href: "/kafka",
    icon: <Box className="h-4 w-4" />,
    title: "Kafka",
    subtitle: "Topics, consumers, messages",
    status: kafkaStatus == null ? "idle" : kafkaStatus.connected ? "ok" : "warn",
    statusLabel: kafkaStatus == null ? "loading" : kafkaStatus.connected ? "connected" : "offline",
    stats: [
      { label: "Topics", value: kafkaStatus ? String(kafkaStatus.topics) : "—" },
      { label: "Consumers", value: kafkaStatus ? String(kafkaStatus.consumers) : "—" },
      { label: "Broker", value: "localhost:9092" },
      { label: "Registry", value: "—" },
    ],
  }), [kafkaStatus])

  const redisCard = useMemo<ModuleCardProps>(() => ({
    href: "/redis",
    icon: <Database className="h-4 w-4" />,
    title: "Redis",
    subtitle: "Pub/Sub channels and keys",
    status: redisStatus == null ? "idle" : redisStatus.connected ? "ok" : "warn",
    statusLabel: redisStatus == null ? "loading" : redisStatus.connected ? "connected" : "offline",
    stats: [
      { label: "Version", value: redisStatus?.version ?? "—" },
      { label: "Keys", value: redisStatus ? String(redisStatus.keys) : "—" },
      { label: "Server", value: "localhost:6379" },
      { label: "DB", value: "0" },
    ],
  }), [redisStatus])

  const webhookCard = useMemo<ModuleCardProps>(() => ({
    href: "/webhooks",
    icon: <Globe className="h-4 w-4" />,
    title: "Webhooks",
    subtitle: "Capture, inspect, replay HTTP",
    tag: "new",
    status: webhookStatus == null ? "idle" : webhookStatus.listening ? "ok" : "warn",
    statusLabel: webhookStatus == null ? "loading" : webhookStatus.listening ? "listening" : "offline",
    stats: [
      { label: "Captured", value: webhookStatus ? String(webhookStatus.total) : "—" },
      { label: "Forward", value: webhookStatus?.forwarding ? "on" : "off" },
      { label: "Endpoint", value: "/webhooks/*" },
      { label: "Verify", value: "hmac" },
    ],
  }), [webhookStatus])

  const totalCaptured =
    (health?.metrics?.total_emails ?? 0) +
    (webhookStatus?.total ?? 0)

  const moduleCards = [
    { key: "email", props: emailCard, loading: !health },
    { key: "kafka", props: kafkaCard, loading: kafkaStatus == null },
    { key: "redis", props: redisCard, loading: redisStatus == null },
    { key: "webhooks", props: webhookCard, loading: webhookStatus == null },
  ] as const

  return (
    <div className="relative flex-1 overflow-y-auto">
      {/* Animated bg layer — blobs + grid mask, behind everything */}
      <div className="pointer-events-none absolute inset-0 z-0 overflow-hidden">
        <div className="blobs">
          <span className="blob blob-c" />
        </div>
        <div className="grid-mask" />
      </div>

      <div className="relative z-10 mx-auto flex min-h-full w-full max-w-6xl flex-col items-center justify-center px-6 py-10">
        {/* Hero */}
        <div className="mb-10 text-center fade-up">
          <div className="mb-4 inline-flex items-center gap-2 rounded-full border border-[var(--accent-red-border)] bg-[var(--accent-red-bg)] px-3 py-1">
            <span className="live-dot" />
            <span className="mono text-[10px] uppercase tracking-[0.14em] text-[var(--accent-red)]">
              live · {totalCaptured} captured
            </span>
          </div>
          <h1 className="text-[clamp(2rem,4.2vw,3.25rem)] font-semibold tracking-tight leading-[1.02]">
            where messages go to{" "}
            <span className="strike text-red-gradient">rest</span>
          </h1>
          <p className="mx-auto mt-4 max-w-lg text-[13px] leading-relaxed text-muted-foreground">
            Capture, inspect, and debug SMTP · Kafka · Redis · Webhooks — one place, one shell, zero noise.
          </p>
        </div>

        {loadErr && (
          <div className="mb-6 w-full max-w-xl rounded-[var(--radius-control)] border border-[var(--status-err)]/40 bg-[var(--status-err)]/10 px-3 py-2 text-center text-[12px] text-[var(--status-err)]">
            {loadErr}
          </div>
        )}

        {/* Module grid */}
        <div className="grid w-full grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-4">
          {moduleCards.map(({ key, props, loading }, index) => (
            <div
              key={key}
              className="home-card-enter h-full"
              style={{ animationDelay: `${20 + index * 50}ms` }}
            >
              <ModuleCard {...props} loading={loading} />
            </div>
          ))}
        </div>

        {/* Quicklinks ribbon */}
        <div className="mt-8 flex flex-wrap items-center justify-center gap-2 text-[11px]">
          <QuickPill icon={<Inbox className="h-3 w-3" />} label="inbox" href="/emails" />
          <QuickPill icon={<BarChart3 className="h-3 w-3" />} label="topics" href="/kafka" />
          <QuickPill icon={<Send className="h-3 w-3" />} label="channels" href="/redis" />
          <QuickPill icon={<Webhook className="h-3 w-3" />} label="hooks" href="/webhooks" />
          <QuickPill icon={<Key className="h-3 w-3" />} label="keys" href="/redis" />
          <QuickPill icon={<Server className="h-3 w-3" />} label="health" href="/" />
        </div>

        <p className="mt-10 text-center text-[10px] text-muted-foreground/60 mono">
          deadLetter {health?.version ?? appVersion}
        </p>
      </div>
    </div>
  )
}

function QuickPill({ icon, label, href }: { icon: React.ReactNode; label: string; href: string }) {
  return (
    <Link
      href={href}
      draggable={false}
      className="pill press transition-all duration-200 hover:!text-foreground hover:!border-[var(--line-strong)] hover:-translate-y-[1px]"
    >
      {icon}
      {label}
    </Link>
  )
}
