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
