// Small formatting helpers shared by the pages: retention windows, timestamps,
// byte sizes, durations, SSE status labels and sender initials.
import { formatDistanceToNow } from "date-fns"

export function formatRetention(minutes?: number) {
  if (!minutes || minutes <= 0) {
    return "—"
  }
  if (minutes >= 1440) {
    const days = minutes / 1440
    return Number.isInteger(days) ? `${days}d` : `${days.toFixed(1)}d`
  }
  if (minutes >= 60) {
    const hours = minutes / 60
    return Number.isInteger(hours) ? `${hours}h` : `${hours.toFixed(1)}h`
  }
  return `${minutes}m`
}

export function formatTimestamp(value?: string) {
  if (!value) {
    return "unknown"
  }
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) {
    return value
  }
  return formatDistanceToNow(date, { addSuffix: true })
}

export function splitRawSections(raw: string) {
  if (!raw) {
    return { headers: "", body: "" }
  }

  const normalized = raw.replace(/\r\n/g, "\n")
  const separator = "\n\n"
  const index = normalized.indexOf(separator)
  if (index === -1) {
    return { headers: "", body: raw }
  }

  return {
    headers: normalized.slice(0, index),
    body: normalized.slice(index + separator.length).replace(/\n/g, "\n"),
  }
}

export function isSameDay(a: Date, b: Date) {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate()
}

export function formatBytes(bytes: number) {
  if (!bytes) {
    return "0 KB"
  }
  const kb = bytes / 1024
  if (kb < 1024) {
    return `${kb.toFixed(1)} KB`
  }
  const mb = kb / 1024
  if (mb < 1024) {
    return `${mb.toFixed(1)} MB`
  }
  const gb = mb / 1024
  return `${gb.toFixed(1)} GB`
}

export function formatSseStatus(status: "connecting" | "connected" | "reconnecting" | "offline") {
  switch (status) {
    case "connected":
      return "connected"
    case "reconnecting":
      return "reconnecting…"
    case "offline":
      return "offline"
    default:
      return "connecting…"
  }
}

export function formatDuration(seconds?: number) {
  if (!seconds || seconds <= 0) {
    return "—"
  }
  const units = [
    { label: "d", value: 86400 },
    { label: "h", value: 3600 },
    { label: "m", value: 60 },
  ]
  let remaining = Math.floor(seconds)
  const parts: string[] = []
  for (const unit of units) {
    if (remaining >= unit.value) {
      const amount = Math.floor(remaining / unit.value)
      remaining %= unit.value
      parts.push(`${amount}${unit.label}`)
      if (parts.length === 2) {
        break
      }
    }
  }
  if (parts.length < 2 && remaining > 0) {
    parts.push(`${remaining}s`)
  }
  return parts.length ? parts.join(" ") : `${Math.floor(seconds)}s`
}

export function getSenderInitials(value: string) {
  if (!value) {
    return "?"
  }
  const [localPart] = value.split("@")
  const sanitized = localPart.replace(/[^a-zA-Z0-9]+/g, " ").trim()
  if (!sanitized) {
    return value.slice(0, 2).toUpperCase()
  }
  const parts = sanitized.split(/\s+/).filter(Boolean)
  if (parts.length === 1) {
    return parts[0].slice(0, 2).toUpperCase()
  }
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase()
}
