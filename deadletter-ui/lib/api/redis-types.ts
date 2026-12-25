// Response and request shapes for the /redis endpoints. Mirrors internal/redis.
export interface RedisConfig {
  addr: string
  password?: string
  db: number
}

export interface RedisConfigResponse {
  config: RedisConfig
  connected: boolean
}

export interface RedisServerInfo {
  version: string
  mode: string
  connected_clients: number
  used_memory_human: string
  uptime_seconds: number
}

export interface RedisInfoResponse {
  info: RedisServerInfo
  keys: number
}

export interface ChannelInfo {
  name: string
  subscribers: number
}

export interface ChannelMessage {
  channel: string
  pattern?: string
  payload: string
  timestamp: number
}

export interface RedisDBInfo {
  db: number
  keys: number
}
