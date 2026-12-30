package service

import (
	"context"
	"errors"
	"sync/atomic"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
	"github.com/go-redis/redis/v8"
	"golang.org/x/sync/singleflight"
)

const (
	ModalityUsageInterval = 5 * time.Minute
	modalityUsageTTL      = 2 * ModalityUsageInterval
	modalityUsageKey      = "new-api:{modality-usage:v1}:snapshot"
	modalityUsageLease    = "new-api:{modality-usage:v1}:lease"
)

// Read and claim in one operation so another node cannot publish between
// a cache miss and lock acquisition. Only the lease owner may rebuild.
const readModalityUsage = `
local snapshot = redis.call('GET', KEYS[2]) or ''
local lease = redis.call('SET', KEYS[1], ARGV[1], 'NX', 'EX', 120)
return {snapshot, lease and 1 or 0}`

// Each publish replaces the entire snapshot. A slow worker cannot overwrite
// a newer result after losing its lease. An empty payload just releases it.
const publishModalityUsage = `
if redis.call('GET', KEYS[1]) ~= ARGV[1] then return 0 end
if ARGV[2] ~= '' then
  redis.call('SET', KEYS[2], ARGV[2], 'EX', ARGV[3])
end
redis.call('DEL', KEYS[1])
return 1`

type modalitySnapshot struct {
	AsOf  int64                    `json:"as_of"`
	Users map[int]map[string]int64 `json:"users"`
}

type modalityUsageCache struct {
	current  atomic.Pointer[modalitySnapshot]
	flight   singleflight.Group
	lastRead atomic.Int64
	retryAt  atomic.Int64
}

var modalityUsage modalityUsageCache
var errUsageUnavailable = errors.New("modality usage snapshot unavailable")

func (s *modalitySnapshot) valid(now int64, lifetime time.Duration) bool {
	return s != nil && s.Users != nil && s.AsOf > 0 && s.AsOf <= now && now-s.AsOf < int64(lifetime/time.Second)
}

// Cache only the log aggregation. The caller's current account tree is
// evaluated against the primary DB after every read, including cache hits.
func GetManagedModalityUsage(ctx context.Context, id, role int) (map[string]int64, int64, error) {
	modalityUsage.lastRead.Store(time.Now().Unix())
	snapshot, err := modalityUsage.get(ctx)
	if err != nil {
		return nil, 0, err
	}
	totals, err := model.ManagedModalityTotals(ctx, id, role, snapshot.Users)
	return totals, snapshot.AsOf, err
}

// Only active deployments need periodic scans. The first request after an
// idle period reloads on demand and starts another active window.
func SyncModalityUsage(ctx context.Context) {
	ticker := time.NewTicker(10 * time.Second)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case now := <-ticker.C:
			if now.Unix()-modalityUsage.lastRead.Load() < int64(modalityUsageTTL/time.Second) {
				_, _ = modalityUsage.get(ctx)
			}
		}
	}
}

func (c *modalityUsageCache) get(ctx context.Context) (*modalitySnapshot, error) {
	now := time.Now().Unix()
	if local := c.current.Load(); local.valid(now, ModalityUsageInterval) {
		return local, nil
	}
	// A disconnected client should not cancel the shared rebuild.
	result := c.flight.DoChan("refresh", func() (any, error) {
		now := time.Now().Unix()
		local := c.current.Load()
		if local.valid(now, ModalityUsageInterval) {
			return local, nil
		}
		if now >= c.retryAt.Load() {
			rebuild, cancel := context.WithTimeout(context.Background(), 90*time.Second)
			defer cancel()
			fresh, err := loadModalityUsage(rebuild, now)
			if err == nil && (local == nil || fresh.AsOf >= local.AsOf) {
				c.current.Store(fresh)
				if !fresh.valid(now, ModalityUsageInterval) {
					c.retryAt.Store(time.Now().Unix() + 5)
				}
				return fresh, nil
			}
			c.retryAt.Store(time.Now().Unix() + 5)
			if err != nil && !errors.Is(err, errUsageUnavailable) {
				common.SysError("modality usage refresh failed: " + err.Error())
			}
		}
		if local.valid(time.Now().Unix(), modalityUsageTTL) {
			return local, nil
		}
		return nil, errUsageUnavailable
	})
	select {
	case <-ctx.Done():
		return nil, ctx.Err()
	case r := <-result:
		if r.Err != nil {
			return nil, r.Err
		}
		return r.Val.(*modalitySnapshot), nil
	}
}

func loadModalityUsage(ctx context.Context, now int64) (*modalitySnapshot, error) {
	client := common.RDB
	var owner string
	var cached modalitySnapshot
	if common.RedisEnabled && client != nil {
		owner = common.GetUUID()
		keys := []string{modalityUsageLease, modalityUsageKey}
		reply, err := client.Eval(ctx, readModalityUsage, keys, owner).Slice()
		if err != nil {
			common.SysError("modality usage Redis unavailable, rebuilding locally")
			owner = ""
		} else {
			raw, _ := reply[0].(string)
			if raw != "" && common.UnmarshalJsonStr(raw, &cached) != nil {
				cached = modalitySnapshot{}
			}
			if reply[1] != int64(1) {
				if cached.valid(now, modalityUsageTTL) {
					return &cached, nil
				}
				return nil, errUsageUnavailable
			}
			if cached.valid(now, ModalityUsageInterval) {
				releaseModalityLease(client, owner, nil)
				return &cached, nil
			}
		}
	}
	users, err := model.GetModalityUsage(ctx, now)
	snapshot := &modalitySnapshot{AsOf: now, Users: users}
	if owner != "" {
		var payload []byte
		if err == nil {
			payload, err = common.Marshal(snapshot)
		}
		if !releaseModalityLease(client, owner, payload) && err == nil {
			return nil, errUsageUnavailable
		}
		if err != nil && cached.valid(time.Now().Unix(), modalityUsageTTL) {
			common.SysError("modality usage refresh failed: " + err.Error())
			return &cached, nil
		}
	}
	return snapshot, err
}

func releaseModalityLease(client *redis.Client, owner string, payload []byte) bool {
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	defer cancel()
	published, err := client.Eval(ctx, publishModalityUsage, []string{modalityUsageLease, modalityUsageKey},
		owner, string(payload), int64(modalityUsageTTL/time.Second)).Int64()
	if err != nil {
		common.SysError("modality usage Redis publish failed")
		// The database result is still usable locally while Redis is offline.
		return true
	}
	return published == 1
}
