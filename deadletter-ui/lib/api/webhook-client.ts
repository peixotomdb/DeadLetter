// Webhook API client: list, get, replay, config and cleanup for /webhook.
import type {
  WebhookListResponse,
  WebhookDetailResponse,
  WebhookReplayResult,
  WebhookConfig,
  WebhookConfigResponse,
  WebhookRequest,
} from "./webhook-types"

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

async function requestJSON<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(buildApiUrl(path), {
    cache: "no-store",
    ...init,
    headers: {
      Accept: "application/json",
      ...(init?.headers ?? {}),
    },
  })
  if (!response.ok) {
    let body: string | null = null
    try { body = await response.text() } catch { body = null }
    throw new Error(`HTTP ${response.status}: ${body?.trim() || response.statusText}`)
  }
  return (await response.json()) as T
}

export async function fetchWebhooks(filters?: { method?: string; path?: string }): Promise<WebhookRequest[]> {
  const params = new URLSearchParams()
  if (filters?.method) params.set("method", filters.method)
  if (filters?.path) params.set("path", filters.path)
  const query = params.toString()
  const data = await requestJSON<WebhookListResponse>(`/webhook/requests${query ? `?${query}` : ""}`)
  return data.items ?? []
}

export async function fetchWebhook(id: string): Promise<WebhookRequest> {
  const data = await requestJSON<WebhookDetailResponse>(`/webhook/requests/${id}`)
  return data.item
}

export async function replayWebhook(id: string, url: string): Promise<WebhookReplayResult> {
  const data = await requestJSON<{ result: WebhookReplayResult }>("/webhook/replay", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ id, url }),
  })
  return data.result
}

export async function fetchWebhookConfig(): Promise<WebhookConfigResponse> {
  return requestJSON<WebhookConfigResponse>("/webhook/config")
}

export async function updateWebhookConfig(config: WebhookConfig): Promise<WebhookConfig> {
  const data = await requestJSON<{ config: WebhookConfig }>("/webhook/config", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(config),
  })
  return data.config
}

export async function cleanupWebhooks(): Promise<{ deleted: number }> {
  return requestJSON<{ deleted: number }>("/webhook/cleanup", { method: "POST" })
}
