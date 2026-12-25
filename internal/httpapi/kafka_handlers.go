package httpapi

import (
	"encoding/base64"
	"encoding/json"
	"net/http"
	"strconv"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/peixotomdb/deadletter/internal/events"
	"github.com/peixotomdb/deadletter/internal/kafka"
)

// ---------- Config ----------

// handleGetKafkaConfig serves GET /kafka/config: returns the Kafka settings and whether the cluster is reachable.
func (s *Server) handleGetKafkaConfig(c *gin.Context) {
	if s.KafkaClient == nil {
		c.JSON(http.StatusOK, gin.H{"config": kafka.DefaultClusterConfig(), "connected": false})
		return
	}
	cfg := s.KafkaClient.Config()
	connected := s.KafkaClient.Ping(c.Request.Context()) == nil
	c.JSON(http.StatusOK, gin.H{"config": cfg, "connected": connected})
}

// handleUpdateKafkaConfig serves PUT /kafka/config: persists Kafka settings and reconnects the client.
func (s *Server) handleUpdateKafkaConfig(c *gin.Context) {
	var cfg kafka.ClusterConfig
	if err := c.ShouldBindJSON(&cfg); err != nil {
		c.JSON(http.StatusBadRequest, ErrorResponse{Error: err.Error()})
		return
	}
	if len(cfg.Brokers) == 0 {
		c.JSON(http.StatusBadRequest, ErrorResponse{Error: "at least one broker is required"})
		return
	}

	if s.KafkaClient != nil {
		s.KafkaClient.Reconfigure(cfg)
	} else {
		s.KafkaClient = kafka.NewClient(cfg)
	}

	if s.ConfigStore != nil {
		s.ConfigStore.UpdateKafka(cfg)
	}

	connected := s.KafkaClient.Ping(c.Request.Context()) == nil
	c.JSON(http.StatusOK, gin.H{"config": cfg, "connected": connected})
}

// ---------- Brokers ----------

// handleListBrokers serves GET /kafka/brokers: lists cluster brokers.
func (s *Server) handleListBrokers(c *gin.Context) {
	if s.KafkaClient == nil {
		c.JSON(http.StatusServiceUnavailable, ErrorResponse{Error: "kafka not configured"})
		return
	}
	brokers, err := s.KafkaClient.ListBrokers(c.Request.Context())
	if err != nil {
		c.JSON(http.StatusBadGateway, ErrorResponse{Error: err.Error()})
		return
	}
	c.JSON(http.StatusOK, gin.H{"brokers": brokers})
}

// ---------- Topics ----------

// handleListTopics serves GET /kafka/topics: lists topics with partition and message counts.
func (s *Server) handleListTopics(c *gin.Context) {
	if s.KafkaClient == nil {
		c.JSON(http.StatusServiceUnavailable, ErrorResponse{Error: "kafka not configured"})
		return
	}
	topics, err := s.KafkaClient.ListTopics(c.Request.Context())
	if err != nil {
		c.JSON(http.StatusBadGateway, ErrorResponse{Error: err.Error()})
		return
	}

	// Enrich with message counts in a single pass (no N+1)
	type enrichedTopic struct {
		kafka.TopicInfo
		MessageCount int64 `json:"message_count"`
	}
	counts := s.KafkaClient.GetAllTopicOffsets(c.Request.Context(), topics)
	enriched := make([]enrichedTopic, len(topics))
	for i, t := range topics {
		enriched[i] = enrichedTopic{TopicInfo: t, MessageCount: counts[t.Name]}
	}
	c.JSON(http.StatusOK, gin.H{"topics": enriched})
}

// handleGetTopic serves GET /kafka/topics/:name: returns per-partition details for one topic.
func (s *Server) handleGetTopic(c *gin.Context) {
	if s.KafkaClient == nil {
		c.JSON(http.StatusServiceUnavailable, ErrorResponse{Error: "kafka not configured"})
		return
	}
	name := c.Param("name")
	topic, err := s.KafkaClient.GetTopic(c.Request.Context(), name)
	if err != nil {
		c.JSON(http.StatusNotFound, ErrorResponse{Error: err.Error()})
		return
	}

	offsets, _ := s.KafkaClient.GetTopicOffsets(c.Request.Context(), name)
	var messageCount int64
	if offsets != nil {
		for _, o := range offsets {
			messageCount += o[1] - o[0]
		}
	}

	c.JSON(http.StatusOK, gin.H{"topic": topic, "message_count": messageCount, "offsets": offsets})
}

// handleCreateTopic serves POST /kafka/topics: creates a topic.
func (s *Server) handleCreateTopic(c *gin.Context) {
	if s.KafkaClient == nil {
		c.JSON(http.StatusServiceUnavailable, ErrorResponse{Error: "kafka not configured"})
		return
	}
	var req kafka.CreateTopicRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, ErrorResponse{Error: err.Error()})
		return
	}
	if req.Name == "" {
		c.JSON(http.StatusBadRequest, ErrorResponse{Error: "topic name is required"})
		return
	}
	if req.Partitions <= 0 {
		req.Partitions = 1
	}
	if req.ReplicationFactor <= 0 {
		req.ReplicationFactor = 1
	}

	if err := s.KafkaClient.CreateTopic(c.Request.Context(), req); err != nil {
		c.JSON(http.StatusBadGateway, ErrorResponse{Error: err.Error()})
		return
	}
	s.Events.Publish(events.Event{Type: "kafka.topic.created", Timestamp: time.Now().UTC(), Payload: map[string]interface{}{"name": req.Name}})
	c.JSON(http.StatusCreated, gin.H{"created": req.Name})
}

// handleDeleteTopic serves DELETE /kafka/topics/:name: deletes a topic.
func (s *Server) handleDeleteTopic(c *gin.Context) {
	if s.KafkaClient == nil {
		c.JSON(http.StatusServiceUnavailable, ErrorResponse{Error: "kafka not configured"})
		return
	}
	name := c.Param("name")
	if err := s.KafkaClient.DeleteTopic(c.Request.Context(), name); err != nil {
		c.JSON(http.StatusBadGateway, ErrorResponse{Error: err.Error()})
		return
	}
	s.Events.Publish(events.Event{Type: "kafka.topic.deleted", Timestamp: time.Now().UTC(), Payload: map[string]interface{}{"name": name}})
	c.JSON(http.StatusOK, gin.H{"deleted": name})
}

// ---------- Messages ----------

// handleBrowseMessages serves GET /kafka/topics/:name/messages: reads a page of messages from one partition.
func (s *Server) handleBrowseMessages(c *gin.Context) {
	if s.KafkaClient == nil {
		c.JSON(http.StatusServiceUnavailable, ErrorResponse{Error: "kafka not configured"})
		return
	}
	topic := c.Param("name")
	partition, _ := strconv.Atoi(c.DefaultQuery("partition", "0"))
	offset, _ := strconv.ParseInt(c.DefaultQuery("offset", "-1"), 10, 64)
	limit, _ := strconv.Atoi(c.DefaultQuery("limit", "50"))
	search := c.Query("search")

	messages, err := s.KafkaClient.BrowseMessages(c.Request.Context(), kafka.BrowseRequest{
		Topic:     topic,
		Partition: partition,
		Offset:    offset,
		Limit:     limit,
		Search:    search,
	})
	if err != nil {
		c.JSON(http.StatusBadGateway, ErrorResponse{Error: err.Error()})
		return
	}
	if messages == nil {
		messages = []kafka.MessageRecord{}
	}
	c.JSON(http.StatusOK, gin.H{"messages": messages, "count": len(messages)})
}

// handleProduceMessage serves POST /kafka/topics/:name/messages: produces a message with optional key and headers.
func (s *Server) handleProduceMessage(c *gin.Context) {
	if s.KafkaClient == nil {
		c.JSON(http.StatusServiceUnavailable, ErrorResponse{Error: "kafka not configured"})
		return
	}
	var req kafka.ProduceRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, ErrorResponse{Error: err.Error()})
		return
	}
	if req.Topic == "" {
		req.Topic = c.Param("name")
	}
	if req.Topic == "" {
		c.JSON(http.StatusBadRequest, ErrorResponse{Error: "topic is required"})
		return
	}

	if err := s.KafkaClient.ProduceMessage(c.Request.Context(), req); err != nil {
		c.JSON(http.StatusBadGateway, ErrorResponse{Error: err.Error()})
		return
	}
	s.Events.Publish(events.Event{Type: "kafka.message.produced", Timestamp: time.Now().UTC(), Payload: map[string]interface{}{"topic": req.Topic, "key": req.Key}})
	c.JSON(http.StatusCreated, gin.H{"produced": true, "topic": req.Topic})
}

// ---------- Consumer Groups ----------

// handleListConsumerGroups serves GET /kafka/consumers: lists consumer groups with total lag.
func (s *Server) handleListConsumerGroups(c *gin.Context) {
	if s.KafkaClient == nil {
		c.JSON(http.StatusServiceUnavailable, ErrorResponse{Error: "kafka not configured"})
		return
	}
	groups, err := s.KafkaClient.ListConsumerGroups(c.Request.Context())
	if err != nil {
		c.JSON(http.StatusBadGateway, ErrorResponse{Error: err.Error()})
		return
	}
	if groups == nil {
		groups = []kafka.ConsumerGroupInfo{}
	}
	c.JSON(http.StatusOK, gin.H{"groups": groups})
}

// handleGetConsumerGroup serves GET /kafka/consumers/:groupId: returns members and per-partition offsets for one group.
func (s *Server) handleGetConsumerGroup(c *gin.Context) {
	if s.KafkaClient == nil {
		c.JSON(http.StatusServiceUnavailable, ErrorResponse{Error: "kafka not configured"})
		return
	}
	groupID := c.Param("groupId")
	group, err := s.KafkaClient.GetConsumerGroup(c.Request.Context(), groupID)
	if err != nil {
		c.JSON(http.StatusNotFound, ErrorResponse{Error: err.Error()})
		return
	}
	c.JSON(http.StatusOK, gin.H{"group": group})
}

// handleResetOffsets serves POST /kafka/consumers/:groupId/reset: resets a group to earliest or latest offsets.
func (s *Server) handleResetOffsets(c *gin.Context) {
	if s.KafkaClient == nil {
		c.JSON(http.StatusServiceUnavailable, ErrorResponse{Error: "kafka not configured"})
		return
	}
	var req kafka.ResetOffsetsRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, ErrorResponse{Error: err.Error()})
		return
	}
	req.GroupID = c.Param("groupId")

	if err := s.KafkaClient.ResetOffsets(c.Request.Context(), req); err != nil {
		c.JSON(http.StatusBadGateway, ErrorResponse{Error: err.Error()})
		return
	}
	s.Events.Publish(events.Event{Type: "kafka.offsets.reset", Timestamp: time.Now().UTC(), Payload: map[string]interface{}{"group_id": req.GroupID, "topic": req.Topic, "to": req.To}})
	c.JSON(http.StatusOK, gin.H{"reset": true, "group_id": req.GroupID, "topic": req.Topic, "to": req.To})
}

// ---------- Schema Registry ----------

// handleListSchemas serves GET /kafka/schemas: lists Schema Registry subjects.
func (s *Server) handleListSchemas(c *gin.Context) {
	if s.SchemaRegistry == nil {
		c.JSON(http.StatusServiceUnavailable, ErrorResponse{Error: "schema registry not configured"})
		return
	}
	subjects, err := s.SchemaRegistry.ListSubjects(c.Request.Context())
	if err != nil {
		c.JSON(http.StatusBadGateway, ErrorResponse{Error: err.Error()})
		return
	}
	if subjects == nil {
		subjects = []kafka.SubjectInfo{}
	}
	c.JSON(http.StatusOK, gin.H{"subjects": subjects})
}

// handleGetSchema serves GET /kafka/schemas/:subject: returns one subject version (latest by default).
func (s *Server) handleGetSchema(c *gin.Context) {
	if s.SchemaRegistry == nil {
		c.JSON(http.StatusServiceUnavailable, ErrorResponse{Error: "schema registry not configured"})
		return
	}
	subject := c.Param("subject")
	version := c.DefaultQuery("version", "latest")
	schema, err := s.SchemaRegistry.GetSchema(c.Request.Context(), subject, version)
	if err != nil {
		c.JSON(http.StatusNotFound, ErrorResponse{Error: err.Error()})
		return
	}
	c.JSON(http.StatusOK, gin.H{"schema": schema})
}

// handleRegisterSchema serves POST /kafka/schemas/:subject: registers a new schema version under a subject.
func (s *Server) handleRegisterSchema(c *gin.Context) {
	if s.SchemaRegistry == nil {
		c.JSON(http.StatusServiceUnavailable, ErrorResponse{Error: "schema registry not configured"})
		return
	}
	subject := c.Param("subject")
	var req kafka.RegisterSchemaRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, ErrorResponse{Error: err.Error()})
		return
	}
	schema, err := s.SchemaRegistry.RegisterSchema(c.Request.Context(), subject, req)
	if err != nil {
		c.JSON(http.StatusBadGateway, ErrorResponse{Error: err.Error()})
		return
	}
	c.JSON(http.StatusCreated, gin.H{"schema": schema})
}

// handleDeleteSchema serves DELETE /kafka/schemas/:subject: deletes a subject from the registry.
func (s *Server) handleDeleteSchema(c *gin.Context) {
	if s.SchemaRegistry == nil {
		c.JSON(http.StatusServiceUnavailable, ErrorResponse{Error: "schema registry not configured"})
		return
	}
	subject := c.Param("subject")
	if err := s.SchemaRegistry.DeleteSubject(c.Request.Context(), subject); err != nil {
		c.JSON(http.StatusBadGateway, ErrorResponse{Error: err.Error()})
		return
	}
	c.JSON(http.StatusOK, gin.H{"deleted": subject})
}

// ---------- Deserialization ----------

// handleDeserializeMessage serves POST /kafka/deserialize: decodes a Confluent wire-format payload using the registry.
func (s *Server) handleDeserializeMessage(c *gin.Context) {
	if s.SchemaRegistry == nil {
		c.JSON(http.StatusServiceUnavailable, ErrorResponse{Error: "schema registry not configured"})
		return
	}

	var req struct {
		Value             string `json:"value"`
		SchemaRegistryURL string `json:"schema_registry_url,omitempty"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, ErrorResponse{Error: err.Error()})
		return
	}
	if req.Value == "" {
		c.JSON(http.StatusBadRequest, ErrorResponse{Error: "value is required"})
		return
	}

	data, err := base64.StdEncoding.DecodeString(req.Value)
	if err != nil {
		c.JSON(http.StatusBadRequest, ErrorResponse{Error: "invalid base64: " + err.Error()})
		return
	}

	sr := s.SchemaRegistry
	if req.SchemaRegistryURL != "" {
		sr = kafka.NewSchemaRegistryClient(req.SchemaRegistryURL)
	}

	result, err := kafka.DeserializeMessage(c.Request.Context(), sr, data)
	if err != nil {
		c.JSON(http.StatusUnprocessableEntity, ErrorResponse{Error: err.Error()})
		return
	}

	c.JSON(http.StatusOK, result)
}

// ---------- Live Tail (SSE) ----------

// handleTailMessages serves GET /kafka/topics/:name/tail: streams new messages for a partition over SSE.
func (s *Server) handleTailMessages(c *gin.Context) {
	if s.KafkaClient == nil {
		c.JSON(http.StatusServiceUnavailable, ErrorResponse{Error: "kafka not configured"})
		return
	}

	flusher, ok := c.Writer.(http.Flusher)
	if !ok {
		c.JSON(http.StatusInternalServerError, ErrorResponse{Error: "streaming not supported"})
		return
	}

	topic := c.Param("name")
	partition, _ := strconv.Atoi(c.DefaultQuery("partition", "0"))

	c.Writer.Header().Set("Content-Type", "text/event-stream")
	c.Writer.Header().Set("Cache-Control", "no-cache")
	c.Writer.Header().Set("Connection", "keep-alive")
	c.Writer.WriteHeader(http.StatusOK)
	flusher.Flush()

	ctx := c.Request.Context()
	msgCh := s.KafkaClient.TailMessages(ctx, topic, partition)

	for {
		select {
		case <-ctx.Done():
			return
		case msg, ok := <-msgCh:
			if !ok {
				return
			}
			data, err := json.Marshal(msg)
			if err != nil {
				continue
			}
			c.Writer.Write([]byte("data: "))
			c.Writer.Write(data)
			c.Writer.Write([]byte("\n\n"))
			flusher.Flush()
		}
	}
}
