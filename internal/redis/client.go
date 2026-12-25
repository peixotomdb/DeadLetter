// Package redis wraps go-redis for the Redis workspace: server info, database
// and key scanning, channel listing, publishing and pub/sub subscriptions that
// are streamed to the UI over SSE.
package redis

import (
	"context"
	"fmt"
	"sort"
	"sync"
	"time"

	"github.com/redis/go-redis/v9"
)

// Config describes how to connect to a Redis instance.
type Config struct {
	Addr     string `json:"addr"`
	Password string `json:"password,omitempty"`
	DB       int    `json:"db"`
}

// DefaultConfig returns a sensible default for local development.
func DefaultConfig() Config {
	return Config{Addr: "localhost:6379", DB: 0}
}

// ChannelMessage represents a received pub/sub message.
type ChannelMessage struct {
	Channel   string `json:"channel"`
	Pattern   string `json:"pattern,omitempty"`
	Payload   string `json:"payload"`
	Timestamp int64  `json:"timestamp"`
}

// ChannelInfo holds info about a channel.
type ChannelInfo struct {
	Name        string `json:"name"`
	Subscribers int    `json:"subscribers"`
}

// ServerInfo holds basic Redis server info.
type ServerInfo struct {
	Version          string `json:"version"`
	Mode             string `json:"mode"`
	ConnectedClients int    `json:"connected_clients"`
	UsedMemory       string `json:"used_memory_human"`
	UptimeSeconds    int    `json:"uptime_seconds"`
}

// Client wraps go-redis for pub/sub and admin operations.
type Client struct {
	mu     sync.RWMutex
	config Config
	rdb    *redis.Client
}

// NewClient creates a Redis client with the given config.
func NewClient(cfg Config) *Client {
	c := &Client{config: cfg}
	c.rdb = c.buildClient()
	return c
}

// Config returns the current config.
func (c *Client) Config() Config {
	c.mu.RLock()
	defer c.mu.RUnlock()
	return c.config
}

// Reconfigure updates the connection settings.
func (c *Client) Reconfigure(cfg Config) {
	c.mu.Lock()
	defer c.mu.Unlock()
	if c.rdb != nil {
		c.rdb.Close()
	}
	c.config = cfg
	c.rdb = c.buildClient()
}

// Close shuts down the Redis client.
func (c *Client) Close() error {
	c.mu.Lock()
	defer c.mu.Unlock()
	if c.rdb != nil {
		return c.rdb.Close()
	}
	return nil
}

func (c *Client) buildClient() *redis.Client {
	return redis.NewClient(&redis.Options{
		Addr:         c.config.Addr,
		Password:     c.config.Password,
		DB:           c.config.DB,
		DialTimeout:  5 * time.Second,
		ReadTimeout:  3 * time.Second,
		WriteTimeout: 3 * time.Second,
	})
}

func (c *Client) client() *redis.Client {
	c.mu.RLock()
	defer c.mu.RUnlock()
	return c.rdb
}

// Ping checks the connection.
func (c *Client) Ping(ctx context.Context) error {
	return c.client().Ping(ctx).Err()
}

// Info returns basic server information.
func (c *Client) Info(ctx context.Context) (*ServerInfo, error) {
	info, err := c.client().Info(ctx, "server", "clients", "memory").Result()
	if err != nil {
		return nil, err
	}
	return parseServerInfo(info), nil
}

// ListChannels returns active pub/sub channels with subscriber counts.
func (c *Client) ListChannels(ctx context.Context, pattern string) ([]ChannelInfo, error) {
	if pattern == "" {
		pattern = "*"
	}
	channels, err := c.client().PubSubChannels(ctx, pattern).Result()
	if err != nil {
		return nil, err
	}

	if len(channels) == 0 {
		return []ChannelInfo{}, nil
	}

	numsub, err := c.client().PubSubNumSub(ctx, channels...).Result()
	if err != nil {
		// Return channels without counts
		result := make([]ChannelInfo, len(channels))
		for i, ch := range channels {
			result[i] = ChannelInfo{Name: ch}
		}
		return result, nil
	}

	result := make([]ChannelInfo, 0, len(channels))
	for _, ch := range channels {
		result = append(result, ChannelInfo{
			Name:        ch,
			Subscribers: int(numsub[ch]),
		})
	}
	sort.Slice(result, func(i, j int) bool { return result[i].Name < result[j].Name })
	return result, nil
}

// Subscribe returns a channel that receives messages for the given patterns.
func (c *Client) Subscribe(ctx context.Context, channels ...string) (<-chan ChannelMessage, func()) {
	rdb := c.client()
	sub := rdb.Subscribe(ctx, channels...)

	ch := make(chan ChannelMessage, 64)
	done := make(chan struct{})

	go func() {
		defer close(ch)
		msgCh := sub.Channel()
		for {
			select {
			case <-ctx.Done():
				return
			case <-done:
				return
			case msg, ok := <-msgCh:
				if !ok {
					return
				}
				cm := ChannelMessage{
					Channel:   msg.Channel,
					Pattern:   msg.Pattern,
					Payload:   msg.Payload,
					Timestamp: time.Now().UnixMilli(),
				}
				select {
				case ch <- cm:
				default:
					// Drop if consumer is slow
				}
			}
		}
	}()

	cancel := func() {
		close(done)
		sub.Close()
	}

	return ch, cancel
}

// PSubscribe returns a channel that receives messages matching the given patterns.
func (c *Client) PSubscribe(ctx context.Context, patterns ...string) (<-chan ChannelMessage, func()) {
	rdb := c.client()
	sub := rdb.PSubscribe(ctx, patterns...)

	ch := make(chan ChannelMessage, 64)
	done := make(chan struct{})

	go func() {
		defer close(ch)
		msgCh := sub.Channel()
		for {
			select {
			case <-ctx.Done():
				return
			case <-done:
				return
			case msg, ok := <-msgCh:
				if !ok {
					return
				}
				cm := ChannelMessage{
					Channel:   msg.Channel,
					Pattern:   msg.Pattern,
					Payload:   msg.Payload,
					Timestamp: time.Now().UnixMilli(),
				}
				select {
				case ch <- cm:
				default:
				}
			}
		}
	}()

	cancel := func() {
		close(done)
		sub.Close()
	}

	return ch, cancel
}

// Publish sends a message to a channel. Returns the number of subscribers that received it.
func (c *Client) Publish(ctx context.Context, channel, message string) (int64, error) {
	return c.client().Publish(ctx, channel, message).Result()
}

// KeyCount returns the total number of keys in the current database.
func (c *Client) KeyCount(ctx context.Context) (int64, error) {
	return c.client().DBSize(ctx).Result()
}

// parseServerInfo extracts key fields from Redis INFO output.
func parseServerInfo(raw string) *ServerInfo {
	info := &ServerInfo{}
	fields := map[string]*string{
		"redis_version":     &info.Version,
		"redis_mode":        &info.Mode,
		"used_memory_human": &info.UsedMemory,
	}
	intFields := map[string]*int{
		"connected_clients": &info.ConnectedClients,
		"uptime_in_seconds": &info.UptimeSeconds,
	}

	for i := 0; i < len(raw); i++ {
		// Find line start
		lineStart := i
		for i < len(raw) && raw[i] != '\n' {
			i++
		}
		line := raw[lineStart:i]
		if len(line) > 0 && line[len(line)-1] == '\r' {
			line = line[:len(line)-1]
		}
		for k, v := range fields {
			if len(line) > len(k)+1 && line[:len(k)+1] == k+":" {
				*v = line[len(k)+1:]
			}
		}
		for k, v := range intFields {
			if len(line) > len(k)+1 && line[:len(k)+1] == k+":" {
				val := line[len(k)+1:]
				n := 0
				for _, c := range val {
					if c >= '0' && c <= '9' {
						n = n*10 + int(c-'0')
					} else {
						break
					}
				}
				*v = n
			}
		}
	}
	return info
}

// DBInfo holds per-database info.
type DBInfo struct {
	DB   int   `json:"db"`
	Keys int64 `json:"keys"`
}

// ListDatabases returns info about databases with keys.
func (c *Client) ListDatabases(ctx context.Context) ([]DBInfo, error) {
	info, err := c.client().Info(ctx, "keyspace").Result()
	if err != nil {
		return nil, err
	}
	var dbs []DBInfo
	for i := 0; i < len(info); i++ {
		lineStart := i
		for i < len(info) && info[i] != '\n' {
			i++
		}
		line := info[lineStart:i]
		if len(line) > 0 && line[len(line)-1] == '\r' {
			line = line[:len(line)-1]
		}
		if len(line) > 2 && line[0] == 'd' && line[1] == 'b' {
			colonIdx := -1
			for j := 2; j < len(line); j++ {
				if line[j] == ':' {
					colonIdx = j
					break
				}
			}
			if colonIdx > 2 {
				dbNum := 0
				for _, c := range line[2:colonIdx] {
					if c >= '0' && c <= '9' {
						dbNum = dbNum*10 + int(c-'0')
					}
				}
				// Parse keys=N from the rest
				rest := line[colonIdx+1:]
				keys := int64(0)
				if len(rest) > 5 && rest[:5] == "keys=" {
					for _, c := range rest[5:] {
						if c >= '0' && c <= '9' {
							keys = keys*10 + int64(c-'0')
						} else {
							break
						}
					}
				}
				dbs = append(dbs, DBInfo{DB: dbNum, Keys: keys})
			}
		}
	}
	if dbs == nil {
		return []DBInfo{}, nil
	}
	sort.Slice(dbs, func(i, j int) bool { return dbs[i].DB < dbs[j].DB })
	return dbs, nil
}

// GetAllKeys returns keys matching a pattern (SCAN-based, safe for production).
func (c *Client) GetAllKeys(ctx context.Context, pattern string, limit int64) ([]string, error) {
	if pattern == "" {
		pattern = "*"
	}
	if limit <= 0 {
		limit = 100
	}

	var keys []string
	var cursor uint64
	for {
		var batch []string
		var err error
		batch, cursor, err = c.client().Scan(ctx, cursor, pattern, 100).Result()
		if err != nil {
			return nil, fmt.Errorf("scan: %w", err)
		}
		keys = append(keys, batch...)
		if int64(len(keys)) >= limit || cursor == 0 {
			break
		}
	}
	if int64(len(keys)) > limit {
		keys = keys[:limit]
	}
	sort.Strings(keys)
	return keys, nil
}
