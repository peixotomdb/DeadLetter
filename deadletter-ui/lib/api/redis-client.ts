// Redis API client: config, server info, channels, publish, key scan.
// Live subscriptions use EventSource directly from the page.
import type {
  RedisConfig,
  RedisConfigResponse,
  RedisInfoResponse,
  ChannelInfo,
  ChannelMessage,
  RedisDBInfo,
} from "./redis-types"

const FALLBACK_API_BASE_URL = "http://localhost:8025"

function resolveApiBaseUrl(): string {
  const env = process.env.NEXT_PUBLIC_API_BASE_URL
  if (env && env.trim().length > 0) return env
  if (typeof window !== "undefined" && window.location?.origin) return window.location.origin
  return FALLBACK_API_BASE_URL
}

function buildApiUrl(path: string): string {
  const base = resolveApiBaseUrl()
  if (!base || base === "/") return path
  return `${base.replace(/\/$/, "")}${path}`
}

export async function fetchRedisConfig(): Promise<RedisConfigResponse> {
  const res = await fetch(buildApiUrl("/redis/config"), { cache: "no-store" })
  if (!res.ok) throw new Error(`Failed to fetch redis config: ${res.statusText}`)
  return res.json()
}

export async function updateRedisConfig(config: RedisConfig): Promise<RedisConfigResponse> {
  const res = await fetch(buildApiUrl("/redis/config"), {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(config),
  })
  if (!res.ok) throw new Error(`Failed to update redis config: ${res.statusText}`)
  return res.json()
}

export async function fetchRedisInfo(): Promise<RedisInfoResponse> {
  const res = await fetch(buildApiUrl("/redis/info"), { cache: "no-store" })
  if (!res.ok) throw new Error(`Failed to fetch redis info: ${res.statusText}`)
  return res.json()
}

export async function fetchRedisChannels(pattern?: string): Promise<{ channels: ChannelInfo[] }> {
  const params = new URLSearchParams()
  if (pattern) params.set("pattern", pattern)
  const res = await fetch(buildApiUrl(`/redis/channels?${params}`), { cache: "no-store" })
  if (!res.ok) throw new Error(`Failed to fetch redis channels: ${res.statusText}`)
  return res.json()
}

export async function publishRedisMessage(channel: string, message: string): Promise<{ published: boolean; receivers: number }> {
  const res = await fetch(buildApiUrl("/redis/publish"), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ channel, message }),
  })
  if (!res.ok) throw new Error(`Failed to publish: ${res.statusText}`)
  return res.json()
}

export async function fetchRedisKeys(pattern?: string, limit?: number): Promise<{ keys: string[]; count: number }> {
  const params = new URLSearchParams()
  if (pattern) params.set("pattern", pattern)
  if (limit) params.set("limit", String(limit))
  const res = await fetch(buildApiUrl(`/redis/keys?${params}`), { cache: "no-store" })
  if (!res.ok) throw new Error(`Failed to fetch keys: ${res.statusText}`)
  return res.json()
}

export async function fetchRedisDatabases(): Promise<{ databases: RedisDBInfo[] }> {
  const res = await fetch(buildApiUrl("/redis/databases"), { cache: "no-store" })
  if (!res.ok) throw new Error(`Failed to fetch databases: ${res.statusText}`)
  return res.json()
}

export function subscribeRedisChannel(channel: string, onMessage: (msg: ChannelMessage) => void): EventSource {
  const url = buildApiUrl(`/redis/subscribe/${encodeURIComponent(channel)}`)
  const es = new EventSource(url)
  es.onmessage = (event) => {
    try {
      const msg: ChannelMessage = JSON.parse(event.data)
      onMessage(msg)
    } catch {}
  }
  return es
}

export function subscribeRedisAll(pattern: string, onMessage: (msg: ChannelMessage) => void): EventSource {
  const params = new URLSearchParams({ pattern })
  const url = buildApiUrl(`/redis/subscribe?${params}`)
  const es = new EventSource(url)
  es.onmessage = (event) => {
    try {
      const msg: ChannelMessage = JSON.parse(event.data)
      onMessage(msg)
    } catch {}
  }
  return es
}
