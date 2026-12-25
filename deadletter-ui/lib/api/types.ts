// Shapes for the email, replay, retention and health endpoints. Mirrors the
// Go types in internal/storage and internal/httpapi.
export interface EmailRecord {
  immutable: {
    id: string
    received_at: string
    size_bytes: number
    envelope: {
      from: string
      to: string[]
    }
    headers: Record<string, string>
    paths: {
      raw: string
      state: string
    }
  }
  state: {
    indexed_at: string
    last_replayed: string
    replay_count: number
    flags: string[]
  }
  derived: {
    repeated: boolean
  }
  parsed?: ParsedEmail
}

export interface ParsedEmail {
  headers: Record<string, string[]>
  bodies: ParsedBody[]
  errors?: string[]
}

export interface ParsedBody {
  content_type: string
  charset?: string
  content: string
  size_bytes: number
  sanitized?: boolean
  error?: string
}

export interface EmailListResponse {
  items: EmailRecord[]
}

export interface EmailResponse {
  item: EmailRecord
}

export interface ReplayConfig {
  enabled: boolean
  host: string
  port: number
  helo: string
  timeout_seconds: number
}

export interface RetentionConfig {
  minutes: number
  days?: number
}

export interface HealthResponse {
  version: string
  uptime_seconds: number
  metrics: {
    total_emails: number
    total_bytes: number
    last_ids: string[]
  }
  timeline: string[]
  smtp: { addr: string; status: string }
  http: { addr: string; status: string }
  storage: { data_dir: string }
  replay: { config: ReplayConfig }
  retention: { config: RetentionConfig }
}

export interface ReplayResult {
  id: string
  success: boolean
  message: string
  destination: string
  envelope_from: string
  envelope_to: string[]
  duration_ms: number
}

export interface ReplayResponse {
  result: ReplayResult
}

export interface ReplayConfigResponse {
  config: ReplayConfig
}

export interface ServerEvent {
  type: string
  timestamp: string
  payload?: Record<string, unknown>
}

export interface RetentionConfigResponse {
  config: RetentionConfig
}

export interface CleanupSummary {
  deleted_ids: string[]
  count: number
  freed_bytes: number
}

export interface CleanupResponse {
  summary: CleanupSummary
}
