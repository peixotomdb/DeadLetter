export interface EmailMetadata {
  id: string
  path: string
  json_path: string
  received_at: string
  size_bytes: number
  from: string
  to: string[]
  subject: string
  date: string
}

export interface EmailListResponse {
  items: EmailMetadata[]
}

export interface EmailResponse {
  item: EmailMetadata
}

export interface ReplayConfig {
  enabled: boolean
  host: string
  port: number
  helo: string
  timeout_seconds: number
}

export interface HealthResponse {
  version: string
  smtp: { addr: string; status: string }
  http: { addr: string; status: string }
  storage: { data_dir: string }
  replay: { config: ReplayConfig }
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
