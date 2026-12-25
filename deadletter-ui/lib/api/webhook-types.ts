// Shapes for the /webhook endpoints. Mirrors the Go types in internal/webhook.
export interface WebhookRequest {
  id: string
  received_at: string
  method: string
  path: string
  query?: string
  headers: Record<string, string>
  content_type: string
  body: string
  body_size_bytes: number
  remote_addr: string
  user_agent: string
  state: {
    indexed_at: string
    replay_count: number
    last_replayed?: string
  }
  forward_result?: {
    url: string
    status_code: number
    duration_ms: number
    error?: string
  }
  verification?: {
    valid: boolean
    error?: string
    webhook_id?: string
    timestamp?: number
  }
}

export interface WebhookListResponse {
  items: WebhookRequest[]
  total: number
}

export interface WebhookDetailResponse {
  item: WebhookRequest
}

export interface WebhookReplayResult {
  id: string
  success: boolean
  message: string
  url: string
  status_code: number
  duration_ms: number
}

export interface WebhookConfig {
  forward: {
    enabled: boolean
    target_url: string
    timeout_seconds: number
    retry_count: number
    retry_delay_ms: number
  }
  response: {
    status_code: number
    body: string
  }
  verification_secret: string
}

export interface WebhookConfigResponse {
  config: WebhookConfig
  metrics: {
    total_requests: number
    total_bytes: number
    last_ids: string[]
  }
}
