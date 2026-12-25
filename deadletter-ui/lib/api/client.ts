// Email API client: base URL resolution, JSON fetch helper and the email,
// replay, retention and health endpoints.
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

const HTML_ERROR_RE = /<(?:!DOCTYPE|html)/i

function cleanErrorBody(status: number, raw: string | null, path: string): string {
  const trimmed = raw?.trim()
  if (!trimmed) {
    return ""
  }
  if (HTML_ERROR_RE.test(trimmed)) {
    const base = getApiBaseUrl()
    if (status === 404) {
      return `Endpoint ${path} not found on ${base}. Check that the API server is running and the base URL is correct.`
    }
    return `Unexpected HTML response from the API (HTTP ${status}).`
  }
  return trimmed
}

async function requestJSON<T>(path: string, init?: RequestInit): Promise<T> {
  let response: Response
  try {
    response = await fetch(buildApiUrl(path), {
      cache: "no-store",
      ...init,
      headers: {
        Accept: "application/json",
        ...(init?.headers ?? {}),
      },
    })
  } catch (error) {
    const base = getApiBaseUrl()
    const message = error instanceof Error ? error.message : "network error"
    throw new Error(`Failed to reach API at ${base}: ${message}`)
  }

  if (!response.ok) {
    let body: string | null = null
    try {
      body = await response.text()
    } catch {
      body = null
    }
    const cleaned = cleanErrorBody(response.status, body, path)
    throw new Error(`HTTP ${response.status}: ${cleaned || response.statusText}`)
  }

  return (await response.json()) as T
}

export async function fetchEmails(): Promise<EmailRecord[]> {
	const data = await requestJSON<EmailListResponse>("/emails")
	return data.items
}

export type SendTestBody = {
	template?: string
	from?: string
	to?: string[]
	subject?: string
	html?: string
	text?: string
}
export type SendTestResult = { ok: boolean; duration_ms: number; target: string; error?: string }

export async function sendTestEmail(body: SendTestBody): Promise<SendTestResult> {
	const res = await fetch(buildApiUrl("/emails/send-test"), {
		method: "POST",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify(body),
	})
	const json = (await res.json().catch(() => null)) as SendTestResult | null
	if (!res.ok || !json?.ok) {
		throw new Error(json?.error || `send-test failed: ${res.status}`)
	}
	return json
}

export async function fetchEmailMetadata(id: string): Promise<EmailRecord> {
	const data = await requestJSON<EmailResponse>(`/emails/${id}`)
	return data.item
}

export async function fetchEmailRaw(id: string): Promise<string> {
  const path = `/emails/${id}/raw`
  let response: Response
  try {
    response = await fetch(buildApiUrl(path), { cache: "no-store" })
  } catch (error) {
    const base = getApiBaseUrl()
    const message = error instanceof Error ? error.message : "network error"
    throw new Error(`Failed to reach API at ${base}: ${message}`)
  }
  if (!response.ok) {
    let body: string | null = null
    try {
      body = await response.text()
    } catch {
      body = null
    }
    const cleaned = cleanErrorBody(response.status, body, path)
    throw new Error(`HTTP ${response.status}: ${cleaned || response.statusText}`)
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
