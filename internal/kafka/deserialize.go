package kafka

import (
	"context"
	"encoding/binary"
	"encoding/hex"
	"encoding/json"
	"fmt"

	"github.com/linkedin/goavro/v2"
)

// DeserializeResult is a decoded Confluent wire-format payload together with
// the schema that was used to decode it.
type DeserializeResult struct {
	Deserialized string `json:"deserialized"`
	SchemaID     int    `json:"schema_id"`
	SchemaType   string `json:"schema_type"`
}

// GetSchemaByID fetches a schema from the registry by its global ID.
func (sr *SchemaRegistryClient) GetSchemaByID(ctx context.Context, id int) (*SchemaVersion, error) {
	if sr.BaseURL == "" {
		return nil, fmt.Errorf("schema registry URL not configured")
	}

	var sv SchemaVersion
	path := fmt.Sprintf("/schemas/ids/%d", id)
	if err := sr.get(ctx, path, &sv); err != nil {
		return nil, err
	}
	sv.ID = id
	return &sv, nil
}

// DeserializeMessage decodes a Confluent wire-format message (magic byte,
// 4-byte schema ID, payload) using the schema fetched from sr. AVRO payloads
// are decoded to JSON; JSON and PROTOBUF payloads are returned as-is.
func DeserializeMessage(ctx context.Context, sr *SchemaRegistryClient, data []byte) (*DeserializeResult, error) {
	if len(data) < 5 || data[0] != 0x00 {
		return nil, fmt.Errorf("not confluent wire format")
	}

	schemaID := int(binary.BigEndian.Uint32(data[1:5]))
	payload := data[5:]

	sv, err := sr.GetSchemaByID(ctx, schemaID)
	if err != nil {
		return nil, fmt.Errorf("fetch schema %d: %w", schemaID, err)
	}

	schemaType := sv.SchemaType
	if schemaType == "" {
		schemaType = "AVRO"
	}

	switch schemaType {
	case "AVRO":
		codec, err := goavro.NewCodec(sv.Schema)
		if err != nil {
			return nil, fmt.Errorf("parse avro schema: %w", err)
		}
		native, _, err := codec.NativeFromBinary(payload)
		if err != nil {
			return nil, fmt.Errorf("avro decode: %w", err)
		}
		jsonBytes, err := json.Marshal(native)
		if err != nil {
			return nil, fmt.Errorf("json marshal: %w", err)
		}
		return &DeserializeResult{
			Deserialized: string(jsonBytes),
			SchemaID:     schemaID,
			SchemaType:   schemaType,
		}, nil

	case "JSON":
		return &DeserializeResult{
			Deserialized: string(payload),
			SchemaID:     schemaID,
			SchemaType:   schemaType,
		}, nil

	case "PROTOBUF":
		return &DeserializeResult{
			Deserialized: hex.EncodeToString(payload),
			SchemaID:     schemaID,
			SchemaType:   schemaType,
		}, nil

	default:
		return nil, fmt.Errorf("unsupported schema type: %s", schemaType)
	}
}
