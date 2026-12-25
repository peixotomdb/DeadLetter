// Package kafka wraps segmentio/kafka-go with the operations the UI needs:
// broker and topic metadata, topic create/delete, message browsing and
// production, consumer-group lag and offset resets, a live tail watcher, and a
// Confluent Schema Registry client with wire-format deserialization.
package kafka

import (
	"context"
	"crypto/tls"
	"encoding/base64"
	"fmt"
	"net"
	"sort"
	"strconv"
	"sync"
	"time"

	"github.com/segmentio/kafka-go"
	"github.com/segmentio/kafka-go/sasl"
	"github.com/segmentio/kafka-go/sasl/plain"
	"github.com/segmentio/kafka-go/sasl/scram"
)

// ClusterConfig describes how to connect to a Kafka cluster.
type ClusterConfig struct {
	Brokers        []string   `json:"brokers"`
	SASL           SASLConfig `json:"sasl"`
	TLS            TLSConfig  `json:"tls"`
	SchemaRegistry string     `json:"schema_registry_url"`
}

// SASLConfig holds SASL authentication settings.
type SASLConfig struct {
	Enabled   bool   `json:"enabled"`
	Mechanism string `json:"mechanism"` // PLAIN, SCRAM-SHA-256, SCRAM-SHA-512
	Username  string `json:"username"`
	Password  string `json:"password"`
}

// TLSConfig holds TLS settings.
type TLSConfig struct {
	Enabled            bool `json:"enabled"`
	InsecureSkipVerify bool `json:"insecure_skip_verify"`
}

// DefaultClusterConfig returns a sensible default for local development.
func DefaultClusterConfig() ClusterConfig {
	return ClusterConfig{
		Brokers: []string{"localhost:9092"},
	}
}

// Client wraps kafka-go to provide admin and message operations.
type Client struct {
	mu     sync.RWMutex
	config ClusterConfig
	dialer *kafka.Dialer
}

// NewClient creates a client with the given config.
func NewClient(cfg ClusterConfig) *Client {
	c := &Client{config: cfg}
	c.dialer = c.buildDialer()
	return c
}

// Config returns the current cluster config.
func (c *Client) Config() ClusterConfig {
	c.mu.RLock()
	defer c.mu.RUnlock()
	return c.config
}

// Reconfigure updates the connection settings.
func (c *Client) Reconfigure(cfg ClusterConfig) {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.config = cfg
	c.dialer = c.buildDialer()
}

func (c *Client) buildDialer() *kafka.Dialer {
	d := &kafka.Dialer{
		Timeout:   10 * time.Second,
		DualStack: true,
	}
	if c.config.TLS.Enabled {
		d.TLS = &tls.Config{InsecureSkipVerify: c.config.TLS.InsecureSkipVerify}
	}
	if c.config.SASL.Enabled {
		d.SASLMechanism = c.buildSASL()
	}
	return d
}

func (c *Client) buildSASL() sasl.Mechanism {
	switch c.config.SASL.Mechanism {
	case "SCRAM-SHA-256":
		m, _ := scram.Mechanism(scram.SHA256, c.config.SASL.Username, c.config.SASL.Password)
		return m
	case "SCRAM-SHA-512":
		m, _ := scram.Mechanism(scram.SHA512, c.config.SASL.Username, c.config.SASL.Password)
		return m
	default:
		return plain.Mechanism{Username: c.config.SASL.Username, Password: c.config.SASL.Password}
	}
}

func (c *Client) transport() *kafka.Transport {
	t := &kafka.Transport{
		DialTimeout: 10 * time.Second,
	}
	if c.config.TLS.Enabled {
		t.TLS = &tls.Config{InsecureSkipVerify: c.config.TLS.InsecureSkipVerify}
	}
	if c.config.SASL.Enabled {
		t.SASL = c.buildSASL()
	}
	return t
}

func (c *Client) brokers() []string {
	c.mu.RLock()
	defer c.mu.RUnlock()
	return c.config.Brokers
}

// ---------- Broker operations ----------

// BrokerInfo describes a single broker node.
type BrokerInfo struct {
	ID   int    `json:"id"`
	Host string `json:"host"`
	Port int    `json:"port"`
	Rack string `json:"rack,omitempty"`
}

// ListBrokers returns all brokers in the cluster.
func (c *Client) ListBrokers(ctx context.Context) ([]BrokerInfo, error) {
	conn, err := c.dialer.DialContext(ctx, "tcp", c.brokers()[0])
	if err != nil {
		return nil, fmt.Errorf("dial broker: %w", err)
	}
	defer conn.Close()

	brokers, err := conn.Brokers()
	if err != nil {
		return nil, fmt.Errorf("list brokers: %w", err)
	}

	result := make([]BrokerInfo, len(brokers))
	for i, b := range brokers {
		result[i] = BrokerInfo{
			ID:   b.ID,
			Host: b.Host,
			Port: b.Port,
			Rack: b.Rack,
		}
	}
	sort.Slice(result, func(i, j int) bool { return result[i].ID < result[j].ID })
	return result, nil
}

// ---------- Topic operations ----------

// TopicInfo describes a topic and its partitions.
type TopicInfo struct {
	Name              string          `json:"name"`
	Partitions        int             `json:"partitions"`
	ReplicationFactor int             `json:"replication_factor"`
	Internal          bool            `json:"internal"`
	PartitionDetails  []PartitionInfo `json:"partition_details,omitempty"`
}

// PartitionInfo describes a single partition.
type PartitionInfo struct {
	ID       int   `json:"id"`
	Leader   int   `json:"leader"`
	Replicas []int `json:"replicas"`
	ISR      []int `json:"isr"`
}

// ListTopics returns all topics in the cluster.
func (c *Client) ListTopics(ctx context.Context) ([]TopicInfo, error) {
	conn, err := c.dialer.DialContext(ctx, "tcp", c.brokers()[0])
	if err != nil {
		return nil, fmt.Errorf("dial broker: %w", err)
	}
	defer conn.Close()

	partitions, err := conn.ReadPartitions()
	if err != nil {
		return nil, fmt.Errorf("read partitions: %w", err)
	}

	topicMap := make(map[string]*TopicInfo)
	for _, p := range partitions {
		t, ok := topicMap[p.Topic]
		if !ok {
			t = &TopicInfo{Name: p.Topic}
			topicMap[p.Topic] = t
		}
		t.Partitions++
		if len(p.Replicas) > t.ReplicationFactor {
			t.ReplicationFactor = len(p.Replicas)
		}
		t.PartitionDetails = append(t.PartitionDetails, PartitionInfo{
			ID:       p.ID,
			Leader:   p.Leader.ID,
			Replicas: brokerIDs(p.Replicas),
			ISR:      brokerIDs(p.Isr),
		})
	}

	result := make([]TopicInfo, 0, len(topicMap))
	for _, t := range topicMap {
		sort.Slice(t.PartitionDetails, func(i, j int) bool {
			return t.PartitionDetails[i].ID < t.PartitionDetails[j].ID
		})
		result = append(result, *t)
	}
	sort.Slice(result, func(i, j int) bool { return result[i].Name < result[j].Name })
	return result, nil
}

// GetTopic returns detail for a single topic.
func (c *Client) GetTopic(ctx context.Context, name string) (*TopicInfo, error) {
	topics, err := c.ListTopics(ctx)
	if err != nil {
		return nil, err
	}
	for _, t := range topics {
		if t.Name == name {
			return &t, nil
		}
	}
	return nil, fmt.Errorf("topic %q not found", name)
}

// CreateTopicRequest holds parameters for creating a topic.
type CreateTopicRequest struct {
	Name              string `json:"name"`
	Partitions        int    `json:"partitions"`
	ReplicationFactor int    `json:"replication_factor"`
}

// CreateTopic creates a new topic.
func (c *Client) CreateTopic(ctx context.Context, req CreateTopicRequest) error {
	conn, err := c.dialer.DialContext(ctx, "tcp", c.brokers()[0])
	if err != nil {
		return fmt.Errorf("dial broker: %w", err)
	}
	defer conn.Close()

	return conn.CreateTopics(kafka.TopicConfig{
		Topic:             req.Name,
		NumPartitions:     req.Partitions,
		ReplicationFactor: req.ReplicationFactor,
	})
}

// DeleteTopic deletes a topic.
func (c *Client) DeleteTopic(ctx context.Context, name string) error {
	conn, err := c.dialer.DialContext(ctx, "tcp", c.brokers()[0])
	if err != nil {
		return fmt.Errorf("dial broker: %w", err)
	}
	defer conn.Close()

	return conn.DeleteTopics(name)
}

// ---------- Message operations ----------

// MessageRecord represents a single Kafka message.
type MessageRecord struct {
	Partition int               `json:"partition"`
	Offset    int64             `json:"offset"`
	Key       string            `json:"key"`
	Value     string            `json:"value"`
	RawValue  string            `json:"raw_value,omitempty"`
	Headers   map[string]string `json:"headers,omitempty"`
	Timestamp time.Time         `json:"timestamp"`
}

// BrowseRequest holds parameters for browsing messages.
type BrowseRequest struct {
	Topic     string
	Partition int
	Offset    int64 // -1 = latest, -2 = earliest
	Limit     int
	Search    string
}

// BrowseMessages reads messages from a topic-partition.
func (c *Client) BrowseMessages(ctx context.Context, req BrowseRequest) ([]MessageRecord, error) {
	if req.Limit <= 0 {
		req.Limit = 50
	}
	if req.Limit > 500 {
		req.Limit = 500
	}

	broker := c.brokers()[0]

	// First, figure out the actual start/end offsets for this partition using a direct connection.
	conn, err := kafka.DialLeader(ctx, "tcp", broker, req.Topic, req.Partition)
	if err != nil {
		return nil, fmt.Errorf("dial leader: %w", err)
	}
	firstOffset, lastOffset, err := conn.ReadOffsets()
	conn.Close()
	if err != nil {
		return nil, fmt.Errorf("read offsets: %w", err)
	}

	// No messages in this partition
	if lastOffset <= firstOffset {
		return []MessageRecord{}, nil
	}

	var startOffset int64
	switch req.Offset {
	case -1: // latest N
		startOffset = lastOffset - int64(req.Limit)
		if startOffset < firstOffset {
			startOffset = firstOffset
		}
	case -2: // earliest
		startOffset = firstOffset
	default:
		startOffset = req.Offset
		if startOffset < firstOffset {
			startOffset = firstOffset
		}
	}

	// Cap how many we'll actually read — don't read past the end
	available := lastOffset - startOffset
	toRead := int64(req.Limit)
	if toRead > available {
		toRead = available
	}
	if toRead <= 0 {
		return []MessageRecord{}, nil
	}

	reader := kafka.NewReader(kafka.ReaderConfig{
		Brokers:   c.brokers(),
		Topic:     req.Topic,
		Partition: req.Partition,
		Dialer:    c.dialer,
		MaxWait:   500 * time.Millisecond,
		MinBytes:  1,
		MaxBytes:  10 * 1024 * 1024, // 10MB
	})
	defer reader.Close()
	reader.SetOffset(startOffset)

	messages := make([]MessageRecord, 0, toRead)
	readCtx, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()

	// Read exactly toRead messages (we know they exist)
	for int64(len(messages)) < toRead {
		msg, err := reader.ReadMessage(readCtx)
		if err != nil {
			break
		}

		record := MessageRecord{
			Partition: msg.Partition,
			Offset:    msg.Offset,
			Key:       string(msg.Key),
			Value:     string(msg.Value),
			RawValue:  base64.StdEncoding.EncodeToString(msg.Value),
			Timestamp: msg.Time,
		}
		if len(msg.Headers) > 0 {
			record.Headers = make(map[string]string, len(msg.Headers))
			for _, h := range msg.Headers {
				record.Headers[h.Key] = string(h.Value)
			}
		}

		if req.Search != "" {
			if !containsIgnoreCase(record.Key, req.Search) &&
				!containsIgnoreCase(record.Value, req.Search) {
				continue
			}
		}

		messages = append(messages, record)
	}

	return messages, nil
}

// ProduceRequest holds parameters for producing a message.
type ProduceRequest struct {
	Topic     string            `json:"topic"`
	Key       string            `json:"key"`
	Value     string            `json:"value"`
	Headers   map[string]string `json:"headers,omitempty"`
	Partition *int              `json:"partition,omitempty"`
}

// ProduceMessage writes a single message to a topic.
func (c *Client) ProduceMessage(ctx context.Context, req ProduceRequest) error {
	w := &kafka.Writer{
		Addr:      kafka.TCP(c.brokers()...),
		Topic:     req.Topic,
		Balancer:  &kafka.LeastBytes{},
		Transport: c.transport(),
	}
	defer w.Close()

	msg := kafka.Message{
		Key:   []byte(req.Key),
		Value: []byte(req.Value),
	}
	for k, v := range req.Headers {
		msg.Headers = append(msg.Headers, kafka.Header{Key: k, Value: []byte(v)})
	}
	if req.Partition != nil {
		msg.Partition = *req.Partition
	}

	return w.WriteMessages(ctx, msg)
}

// TailMessages starts a live consumer that sends new messages to the returned channel.
// Cancel the context to stop tailing. The channel is closed when the consumer stops.
func (c *Client) TailMessages(ctx context.Context, topic string, partition int) <-chan MessageRecord {
	out := make(chan MessageRecord, 64)

	go func() {
		defer close(out)

		reader := kafka.NewReader(kafka.ReaderConfig{
			Brokers:   c.brokers(),
			Topic:     topic,
			Partition: partition,
			Dialer:    c.dialer,
			MaxWait:   200 * time.Millisecond,
			MinBytes:  1,
			MaxBytes:  1024 * 1024,
		})
		defer reader.Close()

		// Start from the latest offset
		reader.SetOffset(kafka.LastOffset)

		for {
			msg, err := reader.ReadMessage(ctx)
			if err != nil {
				return // context cancelled or error
			}

			record := MessageRecord{
				Partition: msg.Partition,
				Offset:    msg.Offset,
				Key:       string(msg.Key),
				Value:     string(msg.Value),
				RawValue:  base64.StdEncoding.EncodeToString(msg.Value),
				Timestamp: msg.Time,
			}
			if len(msg.Headers) > 0 {
				record.Headers = make(map[string]string, len(msg.Headers))
				for _, h := range msg.Headers {
					record.Headers[h.Key] = string(h.Value)
				}
			}

			select {
			case out <- record:
			case <-ctx.Done():
				return
			}
		}
	}()

	return out
}

// ---------- Consumer Group operations ----------

// ConsumerGroupInfo describes a consumer group.
type ConsumerGroupInfo struct {
	GroupID  string           `json:"group_id"`
	State    string           `json:"state"`
	Members  []ConsumerMember `json:"members"`
	Offsets  []ConsumerOffset `json:"offsets"`
	TotalLag int64            `json:"total_lag"`
}

// ConsumerMember represents a member of a consumer group.
type ConsumerMember struct {
	MemberID   string `json:"member_id"`
	ClientID   string `json:"client_id"`
	ClientHost string `json:"client_host"`
}

// ConsumerOffset tracks offset/lag for a partition.
type ConsumerOffset struct {
	Topic         string `json:"topic"`
	Partition     int    `json:"partition"`
	CurrentOffset int64  `json:"current_offset"`
	LogEndOffset  int64  `json:"log_end_offset"`
	Lag           int64  `json:"lag"`
}

// ListConsumerGroups returns all consumer groups in the cluster.
func (c *Client) ListConsumerGroups(ctx context.Context) ([]ConsumerGroupInfo, error) {
	client := &kafka.Client{
		Addr:      kafka.TCP(c.brokers()...),
		Transport: c.transport(),
	}

	listResp, err := client.ListGroups(ctx, &kafka.ListGroupsRequest{})
	if err != nil {
		return nil, fmt.Errorf("list consumer groups: %w", err)
	}
	if len(listResp.Groups) == 0 {
		return []ConsumerGroupInfo{}, nil
	}

	// Batch describe all groups in one request
	groupIDs := make([]string, len(listResp.Groups))
	for i, g := range listResp.Groups {
		groupIDs[i] = g.GroupID
	}

	descResp, err := client.DescribeGroups(ctx, &kafka.DescribeGroupsRequest{GroupIDs: groupIDs})

	result := make([]ConsumerGroupInfo, 0, len(groupIDs))
	if err != nil {
		// Fallback: return just the IDs without details
		for _, id := range groupIDs {
			result = append(result, ConsumerGroupInfo{GroupID: id})
		}
	} else {
		for _, g := range descResp.Groups {
			info := ConsumerGroupInfo{
				GroupID: g.GroupID,
				State:   g.GroupState,
			}
			for _, m := range g.Members {
				info.Members = append(info.Members, ConsumerMember{
					MemberID:   m.MemberID,
					ClientID:   m.ClientID,
					ClientHost: m.ClientHost,
				})
			}
			result = append(result, info)
		}
	}

	sort.Slice(result, func(i, j int) bool { return result[i].GroupID < result[j].GroupID })
	return result, nil
}

// GetConsumerGroup returns detail for a single consumer group including lag.
func (c *Client) GetConsumerGroup(ctx context.Context, groupID string) (*ConsumerGroupInfo, error) {
	client := &kafka.Client{
		Addr:      kafka.TCP(c.brokers()...),
		Transport: c.transport(),
	}

	details, err := c.describeGroup(ctx, client, groupID)
	if err != nil {
		return nil, err
	}

	// Fetch offsets
	offsetResp, err := client.OffsetFetch(ctx, &kafka.OffsetFetchRequest{
		GroupID: groupID,
	})
	if err != nil {
		return details, nil
	}

	var totalLag int64
	for topic, partitions := range offsetResp.Topics {
		for _, p := range partitions {
			endOffset, _ := c.getEndOffset(ctx, topic, p.Partition)
			lag := endOffset - p.CommittedOffset
			if lag < 0 {
				lag = 0
			}
			totalLag += lag
			details.Offsets = append(details.Offsets, ConsumerOffset{
				Topic:         topic,
				Partition:     p.Partition,
				CurrentOffset: p.CommittedOffset,
				LogEndOffset:  endOffset,
				Lag:           lag,
			})
		}
	}
	details.TotalLag = totalLag

	return details, nil
}

// ResetOffsetsRequest holds parameters for resetting consumer group offsets.
type ResetOffsetsRequest struct {
	GroupID string `json:"group_id"`
	Topic   string `json:"topic"`
	To      string `json:"to"` // "earliest", "latest"
}

// ResetOffsets resets consumer group offsets for a topic.
func (c *Client) ResetOffsets(ctx context.Context, req ResetOffsetsRequest) error {
	topicInfo, err := c.GetTopic(ctx, req.Topic)
	if err != nil {
		return err
	}

	conn, err := kafka.DialLeader(ctx, "tcp", c.brokers()[0], req.Topic, 0)
	if err != nil {
		return fmt.Errorf("dial leader: %w", err)
	}
	defer conn.Close()

	offsets := make(map[int]int64)
	for _, p := range topicInfo.PartitionDetails {
		switch req.To {
		case "earliest":
			offsets[p.ID] = kafka.FirstOffset
		default:
			offsets[p.ID] = kafka.LastOffset
		}
	}

	client := &kafka.Client{
		Addr:      kafka.TCP(c.brokers()...),
		Transport: c.transport(),
	}

	topics := make(map[string][]kafka.OffsetCommit)
	for partition, offset := range offsets {
		resolvedOffset := offset
		if offset == kafka.FirstOffset || offset == kafka.LastOffset {
			resolvedOffset, err = c.resolveOffset(ctx, req.Topic, partition, offset)
			if err != nil {
				return fmt.Errorf("resolve offset for partition %d: %w", partition, err)
			}
		}
		topics[req.Topic] = append(topics[req.Topic], kafka.OffsetCommit{
			Partition: partition,
			Offset:    resolvedOffset,
		})
	}

	_, err = client.OffsetCommit(ctx, &kafka.OffsetCommitRequest{
		GroupID: req.GroupID,
		Topics:  topics,
	})
	return err
}

func (c *Client) resolveOffset(ctx context.Context, topic string, partition int, offset int64) (int64, error) {
	conn, err := kafka.DialLeader(ctx, "tcp", c.brokers()[0], topic, partition)
	if err != nil {
		return 0, err
	}
	defer conn.Close()

	if offset == kafka.FirstOffset {
		first, _, err := conn.ReadOffsets()
		return first, err
	}
	_, last, err := conn.ReadOffsets()
	return last, err
}

func (c *Client) describeGroup(ctx context.Context, client *kafka.Client, groupID string) (*ConsumerGroupInfo, error) {
	resp, err := client.DescribeGroups(ctx, &kafka.DescribeGroupsRequest{
		GroupIDs: []string{groupID},
	})
	if err != nil {
		return nil, fmt.Errorf("describe group %q: %w", groupID, err)
	}

	for _, g := range resp.Groups {
		if g.GroupID != groupID {
			continue
		}
		info := &ConsumerGroupInfo{
			GroupID: g.GroupID,
			State:   g.GroupState,
		}
		for _, m := range g.Members {
			info.Members = append(info.Members, ConsumerMember{
				MemberID:   m.MemberID,
				ClientID:   m.ClientID,
				ClientHost: m.ClientHost,
			})
		}
		return info, nil
	}
	return nil, fmt.Errorf("group %q not found", groupID)
}

func (c *Client) getEndOffset(ctx context.Context, topic string, partition int) (int64, error) {
	conn, err := kafka.DialLeader(ctx, "tcp", c.brokers()[0], topic, partition)
	if err != nil {
		return 0, err
	}
	defer conn.Close()

	_, last, err := conn.ReadOffsets()
	return last, err
}

// Ping checks connectivity to the cluster.
func (c *Client) Ping(ctx context.Context) error {
	brokers := c.brokers()
	if len(brokers) == 0 {
		return fmt.Errorf("no brokers configured")
	}
	conn, err := c.dialer.DialContext(ctx, "tcp", brokers[0])
	if err != nil {
		return fmt.Errorf("cannot reach broker %s: %w", brokers[0], err)
	}
	conn.Close()
	return nil
}

// GetTopicOffsets returns the earliest and latest offset for each partition.
func (c *Client) GetTopicOffsets(ctx context.Context, topic string) (map[int][2]int64, error) {
	topicInfo, err := c.GetTopic(ctx, topic)
	if err != nil {
		return nil, err
	}
	return c.getOffsetsForPartitions(ctx, topic, topicInfo.PartitionDetails)
}

// getOffsetsForPartitions fetches offsets reusing one connection per partition, used internally
// to avoid re-listing topics when we already have partition info.
func (c *Client) getOffsetsForPartitions(ctx context.Context, topic string, partitions []PartitionInfo) (map[int][2]int64, error) {
	offsets := make(map[int][2]int64, len(partitions))
	for _, p := range partitions {
		conn, err := kafka.DialLeader(ctx, "tcp", c.brokers()[0], topic, p.ID)
		if err != nil {
			continue
		}
		first, last, err := conn.ReadOffsets()
		conn.Close()
		if err != nil {
			continue
		}
		offsets[p.ID] = [2]int64{first, last}
	}
	return offsets, nil
}

// GetAllTopicOffsets fetches offsets for all topics in a single pass, avoiding N+1 queries.
func (c *Client) GetAllTopicOffsets(ctx context.Context, topics []TopicInfo) map[string]int64 {
	result := make(map[string]int64, len(topics))
	for _, t := range topics {
		var total int64
		for _, p := range t.PartitionDetails {
			conn, err := kafka.DialLeader(ctx, "tcp", c.brokers()[0], t.Name, p.ID)
			if err != nil {
				continue
			}
			first, last, err := conn.ReadOffsets()
			conn.Close()
			if err != nil {
				continue
			}
			total += last - first
		}
		result[t.Name] = total
	}
	return result
}

func brokerIDs(brokers []kafka.Broker) []int {
	ids := make([]int, len(brokers))
	for i, b := range brokers {
		ids[i] = b.ID
	}
	return ids
}

func containsIgnoreCase(s, substr string) bool {
	if substr == "" {
		return true
	}
	sLower := toLower(s)
	subLower := toLower(substr)
	return len(sLower) >= len(subLower) && (sLower == subLower || len(sLower) > 0 && containsStr(sLower, subLower))
}

func toLower(s string) string {
	b := make([]byte, len(s))
	for i := 0; i < len(s); i++ {
		c := s[i]
		if c >= 'A' && c <= 'Z' {
			c += 'a' - 'A'
		}
		b[i] = c
	}
	return string(b)
}

func containsStr(s, substr string) bool {
	for i := 0; i <= len(s)-len(substr); i++ {
		if s[i:i+len(substr)] == substr {
			return true
		}
	}
	return false
}

// HostPort formats a broker address.
func HostPort(host string, port int) string {
	return net.JoinHostPort(host, strconv.Itoa(port))
}
