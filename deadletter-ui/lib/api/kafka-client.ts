// Kafka API client: config, brokers, topics, messages, consumer groups,
// Schema Registry and deserialization endpoints.
import type {
  KafkaConfig,
  KafkaConfigResponse,
  BrokerInfo,
  TopicInfo,
  TopicDetailResponse,
  MessageRecord,
  ConsumerGroupInfo,
  SubjectInfo,
  SchemaVersion,
  ProduceRequest,
  CreateTopicRequest,
  DeserializeResponse,
} from "./kafka-types"

const FALLBACK_API_BASE_URL = "http://localhost:8025"

function resolveApiBaseUrl(): string {
  const env = process.env.NEXT_PUBLIC_API_BASE_URL
  if (env && env.trim().length > 0) return env
  if (typeof window !== "undefined" && window.location?.origin) return window.location.origin
  return FALLBACK_API_BASE_URL
}

function buildApiUrl(path: string): string {
  const base = resolveApiBaseUrl()
  if (!base || base === "/") return path
  return `${base.replace(/\/$/, "")}${path}`
}

async function requestJSON<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(buildApiUrl(path), {
    cache: "no-store",
    ...init,
    headers: { Accept: "application/json", ...(init?.headers ?? {}) },
  })
  if (!response.ok) {
    let body = ""
    try { body = await response.text() } catch {}
    const parsed = body ? tryParseError(body) : response.statusText
    throw new Error(`HTTP ${response.status}: ${parsed}`)
  }
  return (await response.json()) as T
}

function tryParseError(body: string): string {
  try {
    const obj = JSON.parse(body)
    return obj.error || body
  } catch {
    return body
  }
}

// ---------- Config ----------

export async function fetchKafkaConfig(): Promise<KafkaConfigResponse> {
  return requestJSON<KafkaConfigResponse>("/kafka/config")
}

export async function updateKafkaConfig(config: Partial<KafkaConfig>): Promise<KafkaConfigResponse> {
  return requestJSON<KafkaConfigResponse>("/kafka/config", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(config),
  })
}

// ---------- Brokers ----------

export async function fetchBrokers(): Promise<BrokerInfo[]> {
  const data = await requestJSON<{ brokers: BrokerInfo[] }>("/kafka/brokers")
  return data.brokers ?? []
}

// ---------- Topics ----------

export async function fetchTopics(): Promise<TopicInfo[]> {
  const data = await requestJSON<{ topics: TopicInfo[] }>("/kafka/topics")
  return data.topics ?? []
}

export async function fetchTopic(name: string): Promise<TopicDetailResponse> {
  return requestJSON<TopicDetailResponse>(`/kafka/topics/${encodeURIComponent(name)}`)
}

export async function createTopic(req: CreateTopicRequest): Promise<void> {
  await requestJSON<unknown>("/kafka/topics", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(req),
  })
}

export async function deleteTopic(name: string): Promise<void> {
  await requestJSON<unknown>(`/kafka/topics/${encodeURIComponent(name)}`, {
    method: "DELETE",
  })
}

// ---------- Messages ----------

export async function browseMessages(
  topic: string,
  opts: { partition?: number; offset?: number; limit?: number; search?: string } = {},
): Promise<MessageRecord[]> {
  const params = new URLSearchParams()
  if (opts.partition !== undefined) params.set("partition", String(opts.partition))
  if (opts.offset !== undefined) params.set("offset", String(opts.offset))
  if (opts.limit !== undefined) params.set("limit", String(opts.limit))
  if (opts.search) params.set("search", opts.search)
  const qs = params.toString()
  const path = `/kafka/topics/${encodeURIComponent(topic)}/messages${qs ? `?${qs}` : ""}`
  const data = await requestJSON<{ messages: MessageRecord[]; count: number }>(path)
  return data.messages ?? []
}

export async function produceMessage(topic: string, req: ProduceRequest): Promise<void> {
  await requestJSON<unknown>(`/kafka/topics/${encodeURIComponent(topic)}/messages`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(req),
  })
}

// ---------- Consumer Groups ----------

export async function fetchConsumerGroups(): Promise<ConsumerGroupInfo[]> {
  const data = await requestJSON<{ groups: ConsumerGroupInfo[] }>("/kafka/consumers")
  return data.groups ?? []
}

export async function fetchConsumerGroup(groupId: string): Promise<ConsumerGroupInfo> {
  const data = await requestJSON<{ group: ConsumerGroupInfo }>(`/kafka/consumers/${encodeURIComponent(groupId)}`)
  return data.group
}

export async function resetOffsets(groupId: string, topic: string, to: "earliest" | "latest"): Promise<void> {
  await requestJSON<unknown>(`/kafka/consumers/${encodeURIComponent(groupId)}/reset`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ topic, to }),
  })
}

// ---------- Schema Registry ----------

export async function fetchSchemas(): Promise<SubjectInfo[]> {
  const data = await requestJSON<{ subjects: SubjectInfo[] }>("/kafka/schemas")
  return data.subjects ?? []
}

export async function fetchSchema(subject: string, version?: string): Promise<SchemaVersion> {
  const qs = version ? `?version=${version}` : ""
  const data = await requestJSON<{ schema: SchemaVersion }>(`/kafka/schemas/${encodeURIComponent(subject)}${qs}`)
  return data.schema
}

export async function registerSchema(subject: string, schema: string, schemaType?: string): Promise<SchemaVersion> {
  const data = await requestJSON<{ schema: SchemaVersion }>(`/kafka/schemas/${encodeURIComponent(subject)}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ schema, schemaType: schemaType || "AVRO" }),
  })
  return data.schema
}

export async function deleteSchema(subject: string): Promise<void> {
  await requestJSON<unknown>(`/kafka/schemas/${encodeURIComponent(subject)}`, {
    method: "DELETE",
  })
}

// ---------- Deserialization ----------

export async function deserializeMessage(rawValue: string): Promise<DeserializeResponse> {
  return requestJSON<DeserializeResponse>("/kafka/deserialize", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ value: rawValue }),
  })
}
