import type { EmailListResponse, EmailMetadata, EmailResponse } from "./types"

const DEFAULT_BASE_URL = "http://localhost:8025"
const API_BASE_URL = process.env.NEXT_PUBLIC_API_BASE_URL ?? DEFAULT_BASE_URL

async function requestJSON<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${API_BASE_URL}${path}`, {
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

export async function fetchEmails(): Promise<EmailMetadata[]> {
  const data = await requestJSON<EmailListResponse>("/emails")
  return data.items
}

export async function fetchEmailMetadata(id: string): Promise<EmailMetadata> {
  const data = await requestJSON<EmailResponse>(`/emails/${id}`)
  return data.item
}

export async function fetchEmailRaw(id: string): Promise<string> {
  const response = await fetch(`${API_BASE_URL}/emails/${id}/raw`, { cache: "no-store" })
  if (!response.ok) {
    const text = await response.text()
    throw new Error(`HTTP ${response.status}: ${text || response.statusText}`)
  }

  return await response.text()
}
