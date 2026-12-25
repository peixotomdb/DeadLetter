// Self-update API client: check for a newer release and apply it in place.
import { getApiBaseUrl } from "./client"

export type UpdateCheckResponse = {
  current: string
  latest: string
  update_available: boolean
}

export type UpdateApplyResponse = {
  ok: boolean
  from: string
  to: string
  restart_required: boolean
  log?: string
}

function buildUrl(path: string): string {
  const base = getApiBaseUrl()
  if (!base || base === "/") return path
  return `${base.replace(/\/$/, "")}${path}`
}

async function requestJSON<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(buildUrl(path), {
    cache: "no-store",
    ...init,
    headers: {
      Accept: "application/json",
      ...(init?.headers ?? {}),
    },
  })
  if (!res.ok) {
    let body: unknown = null
    try {
      body = await res.json()
    } catch {
      body = null
    }
    const message =
      (body as { error?: string } | null)?.error ??
      `HTTP ${res.status}: ${res.statusText}`
    throw new Error(message)
  }
  return (await res.json()) as T
}

export function checkForUpdates(): Promise<UpdateCheckResponse> {
  return requestJSON<UpdateCheckResponse>("/update/check")
}

export function applyUpdate(): Promise<UpdateApplyResponse> {
  return requestJSON<UpdateApplyResponse>("/update/apply", { method: "POST" })
}
