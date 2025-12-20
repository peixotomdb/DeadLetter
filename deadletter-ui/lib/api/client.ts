import type {
  CleanupResponse,
  CleanupSummary,
  EmailListResponse,
  EmailRecord,
  EmailResponse,
  HealthResponse,
  ReplayConfig,
  ReplayConfigResponse,
  ReplayResponse,
  RetentionConfig,
  RetentionConfigResponse,
} from "./types"

const FALLBACK_API_BASE_URL = "http://localhost:8025"

function resolveApiBaseUrl(): string {
  const env = process.env.NEXT_PUBLIC_API_BASE_URL
  if (env && env.trim().length > 0) {
    return env
  }
  if (typeof window !== "undefined" && window.location?.origin) {
    return window.location.origin
  }
  return FALLBACK_API_BASE_URL
}

function buildApiUrl(path: string): string {
  const base = resolveApiBaseUrl()
  if (!base || base === "/") {
    return path
  }
  return `${base.replace(/\/$/, "")}${path}`
}

export function getApiBaseUrl(): string {
  return resolveApiBaseUrl()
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
    const text = await response.text()
    throw new Error(`HTTP ${response.status}: ${text || response.statusText}`)
  }

  return (await response.json()) as T
}

export async function fetchEmails(): Promise<EmailRecord[]> {
	const data = await requestJSON<EmailListResponse>("/emails")
	return data.items
}

export async function fetchEmailMetadata(id: string): Promise<EmailRecord> {
	const data = await requestJSON<EmailResponse>(`/emails/${id}`)
	return data.item
}

export async function fetchEmailRaw(id: string): Promise<string> {
  const response = await fetch(buildApiUrl(`/emails/${id}/raw`), { cache: "no-store" })
  if (!response.ok) {
    const text = await response.text()
    throw new Error(`HTTP ${response.status}: ${text || response.statusText}`)
  }

  return await response.text()
}

export function fetchHealth(): Promise<HealthResponse> {
  return requestJSON<HealthResponse>("/health")
}

export async function fetchReplayConfig(): Promise<ReplayConfig> {
  const data = await requestJSON<ReplayConfigResponse>("/config/replay")
  return data.config
}

export async function updateReplayConfig(config: Partial<ReplayConfig>): Promise<ReplayConfig> {
  const data = await requestJSON<ReplayConfigResponse>("/config/replay", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(config),
  })
  return data.config
}

export async function replayEmail(id: string) {
  const data = await requestJSON<ReplayResponse>("/replay", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ id }),
  })
  return data.result
}

export async function updateRetentionConfig(config: Partial<RetentionConfig>): Promise<RetentionConfig> {
  const data = await requestJSON<RetentionConfigResponse>("/config/retention", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(config),
  })
  return data.config
}

export type CleanupScope = "retention" | "all"

export async function runRetentionCleanup(): Promise<CleanupSummary> {
  const data = await requestJSON<CleanupResponse>("/retention/cleanup", {
    method: "POST",
  })
  return data.summary
}

export async function deleteAllEmails(): Promise<CleanupSummary> {
  const data = await requestJSON<CleanupResponse>("/retention/cleanup/all", {
    method: "POST",
  })
  return data.summary
}
