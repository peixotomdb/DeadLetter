// Response and request shapes for the /kafka endpoints. Mirrors the Go types
// in internal/kafka and internal/httpapi.
export interface KafkaConfig {
  brokers: string[]
  sasl: {
    enabled: boolean
    mechanism: string
    username: string
    password: string
  }
  tls: {
    enabled: boolean
    insecure_skip_verify: boolean
  }
  schema_registry_url: string
}

export interface KafkaConfigResponse {
  config: KafkaConfig
  connected: boolean
}

export interface BrokerInfo {
  id: number
  host: string
  port: number
  rack?: string
}

export interface PartitionInfo {
  id: number
  leader: number
  replicas: number[]
  isr: number[]
}

export interface TopicInfo {
  name: string
  partitions: number
  replication_factor: number
  internal: boolean
  partition_details?: PartitionInfo[]
  message_count?: number
}

export interface TopicDetailResponse {
  topic: TopicInfo
  message_count: number
  offsets: Record<string, [number, number]>
}

export interface MessageRecord {
  partition: number
  offset: number
  key: string
  value: string
  raw_value?: string
  headers?: Record<string, string>
  timestamp: string
}

export interface DeserializeResponse {
  deserialized: string
  schema_id: number
  schema_type: string
}

export interface ConsumerGroupInfo {
  group_id: string
  state: string
  members: ConsumerMember[]
  offsets: ConsumerOffset[]
  total_lag: number
}

export interface ConsumerMember {
  member_id: string
  client_id: string
  client_host: string
}

export interface ConsumerOffset {
  topic: string
  partition: number
  current_offset: number
  log_end_offset: number
  lag: number
}

export interface SubjectInfo {
  subject: string
  versions: number[]
  last_schema?: SchemaVersion
}

export interface SchemaVersion {
  subject: string
  version: number
  id: number
  schemaType?: string
  schema: string
}

export interface ProduceRequest {
  topic?: string
  key: string
  value: string
  headers?: Record<string, string>
  partition?: number
}

export interface CreateTopicRequest {
  name: string
  partitions: number
  replication_factor: number
}
