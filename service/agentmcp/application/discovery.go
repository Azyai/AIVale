package application

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"net/url"
	"strings"

	"github.com/QuantumNous/new-api/common"
	agenttypes "github.com/QuantumNous/new-api/types/agent"
)

type Connector interface {
	Validate(string) error
	Probe(context.Context, string, string, []byte, bool) (agenttypes.MCPDiscoverySnapshot, error)
}

type SecretConsumer interface {
	WithSecretVersion(context.Context, int64, int64, string, int64, func([]byte) error, string) error
}

type Service struct {
	repo        CatalogRepository
	connector   Connector
	credentials SecretConsumer
	enabled     func() bool
}

func New(repo CatalogRepository, connector Connector, credentials SecretConsumer, enabled func() bool) *Service {
	return &Service{repo: repo, connector: connector, credentials: credentials, enabled: enabled}
}

func (service *Service) available() error {
	if service == nil || service.repo == nil || service.enabled == nil || !service.enabled() {
		return agenttypes.NewError(agenttypes.RuntimeUnavailable, nil)
	}
	return nil
}

func digest(data []byte) string { sum := sha256.Sum256(data); return hex.EncodeToString(sum[:]) }

func requestIdentity(operation, key string, input any) (string, string, error) {
	if len(key) < 16 || len(key) > 128 || strings.ContainsFunc(key, func(r rune) bool { return r < 0x21 || r > 0x7e }) {
		return "", "", agenttypes.NewInvalidArgument("idempotency_key", "A visible ASCII idempotency key of 16 to 128 characters is required")
	}
	data, err := common.Marshal([]any{operation, input})
	return digest([]byte(key)), digest(data), err
}

func (service *Service) Create(ctx context.Context, workspaceID int64, config agenttypes.MCPConnectionConfig, key, requestID string) (agenttypes.MCPConnection, error) {
	var result agenttypes.MCPConnection
	if err := service.available(); err != nil {
		return result, err
	}
	keyHash, requestHash, err := requestIdentity("mcp.create", key, config)
	if err != nil {
		return result, err
	}
	err = service.repo.WithWorkspace(ctx, workspaceID, requestID, func(tx CatalogTransaction) error {
		receipt, err := tx.Receipt("mcp.create", keyHash)
		if err != nil {
			return err
		}
		if receipt != nil {
			if receipt.RequestHash != requestHash {
				return agenttypes.NewError(agenttypes.IdempotencyConflict, nil)
			}
			result, err = tx.Connection(receipt.ResourceID)
			return err
		}
		if service.connector == nil {
			return agenttypes.NewError(agenttypes.RuntimeUnavailable, nil)
		}
		if err := service.connector.Validate(config.EndpointURL); err != nil {
			return err
		}
		result, err = tx.Create(config)
		if err != nil {
			return err
		}
		encoded, err := common.Marshal(map[string]int64{"connection_id": result.ID})
		if err != nil {
			return err
		}
		return tx.SaveReceipt("mcp.create", keyHash, agenttypes.MCPReceipt{ResourceID: result.ID, RequestHash: requestHash, Response: string(encoded)})
	})
	return result, err
}

type ProbeResult struct {
	Connection      agenttypes.MCPConnection
	ProtocolVersion string
	Capabilities    string
}

// Probe captures authorization in a short transaction, uses the secret outside
// SQL locks, then rechecks all current facts before committing any observation.
func (service *Service) Probe(ctx context.Context, workspaceID, connectionID, revision int64, discover bool, key, requestID string) (ProbeResult, agenttypes.MCPDiscoveryResult, error) {
	var probe ProbeResult
	var result agenttypes.MCPDiscoveryResult
	if err := service.available(); err != nil {
		return probe, result, err
	}
	keyHash, requestHash := "", ""
	var err error
	if discover {
		keyHash, requestHash, err = requestIdentity("mcp.discover", key, []int64{connectionID, revision})
		if err != nil {
			return probe, result, err
		}
	}
	var connection agenttypes.MCPConnection
	var fence agenttypes.MCPDiscoverySnapshot
	replayed := false
	err = service.repo.WithWorkspace(ctx, workspaceID, requestID, func(tx CatalogTransaction) error {
		connection, err = tx.Connection(connectionID)
		if err != nil {
			return err
		}
		if discover {
			receipt, err := tx.Receipt("mcp.discover", keyHash)
			if err != nil {
				return err
			}
			if receipt != nil {
				if receipt.RequestHash != requestHash || receipt.ResourceID != connectionID {
					return agenttypes.NewError(agenttypes.IdempotencyConflict, nil)
				}
				if common.UnmarshalJsonStr(receipt.Response, &result) != nil || result.ConnectionID != connectionID {
					return agenttypes.NewError(agenttypes.InternalError, nil)
				}
				replayed = true
				return nil
			}
		}
		if revision <= 0 || connection.Revision != revision {
			return agenttypes.NewError(agenttypes.DraftRevisionConflict, nil)
		}
		version, err := tx.CredentialVersion(connectionID)
		if err != nil {
			return err
		}
		fence = agenttypes.MCPDiscoverySnapshot{ConnectionID: connectionID, ExpectedRevision: revision, PolicyEpoch: connection.PolicyEpoch, CredentialSecretVersion: version}
		return nil
	})
	if err != nil || replayed {
		return probe, result, err
	}
	if service.connector == nil {
		return probe, result, agenttypes.NewError(agenttypes.RuntimeUnavailable, nil)
	}
	if err := service.connector.Validate(connection.EndpointURL); err != nil {
		return probe, result, service.recordFailure(ctx, workspaceID, fence, requestID, err)
	}
	var snapshot agenttypes.MCPDiscoverySnapshot
	consume := func(secret []byte) error {
		if err := service.available(); err != nil {
			return err
		}
		snapshot, err = service.connector.Probe(ctx, connection.EndpointURL, connection.AuthMode, secret, discover)
		return err
	}
	if connection.CredentialID == nil {
		err = consume(nil)
	} else if service.credentials == nil {
		err = agenttypes.NewError(agenttypes.RuntimeUnavailable, nil)
	} else {
		endpoint, _ := url.Parse(connection.EndpointURL)
		var networkError error
		err = service.credentials.WithSecretVersion(ctx, workspaceID, *connection.CredentialID, strings.ToLower(endpoint.Hostname()), fence.CredentialSecretVersion, func(secret []byte) error { networkError = consume(secret); return networkError }, requestID)
		if networkError != nil {
			err = networkError
		}
	}
	if err != nil {
		return probe, result, service.recordFailure(ctx, workspaceID, fence, requestID, err)
	}
	fence.ProtocolVersion, fence.Capabilities, fence.Tools = snapshot.ProtocolVersion, snapshot.Capabilities, snapshot.Tools
	if err := service.available(); err != nil {
		return probe, result, err
	}
	err = service.repo.WithWorkspace(ctx, workspaceID, requestID, func(tx CatalogTransaction) error {
		if !discover {
			probe.Connection, err = tx.Check(fence, "")
			probe.ProtocolVersion, probe.Capabilities = snapshot.ProtocolVersion, snapshot.Capabilities
			return err
		}
		// Concurrent successful delivery of the same key may have completed while
		// the read-only remote request was in flight. Never apply it twice.
		receipt, err := tx.Receipt("mcp.discover", keyHash)
		if err != nil {
			return err
		}
		if receipt != nil {
			if receipt.RequestHash != requestHash {
				return agenttypes.NewError(agenttypes.IdempotencyConflict, nil)
			}
			return common.UnmarshalJsonStr(receipt.Response, &result)
		}
		before, err := tx.Tools(connectionID)
		if err != nil {
			return err
		}
		connection, err = tx.Sync(fence)
		if err != nil {
			return err
		}
		after, err := tx.Tools(connectionID)
		if err != nil {
			return err
		}
		result = agenttypes.MCPDiscoveryResult{ConnectionID: connectionID, Revision: connection.Revision, DiscoveryRevision: connection.DiscoveryRevision}
		previous := map[string]agenttypes.MCPTool{}
		for _, tool := range before {
			if tool.Present {
				previous[tool.Name] = tool
			}
		}
		for _, tool := range after {
			if !tool.Present {
				continue
			}
			old, exists := previous[tool.Name]
			switch {
			case !exists:
				result.Added++
			case old.SchemaHash != tool.SchemaHash:
				result.Changed++
			default:
				result.Unchanged++
			}
			delete(previous, tool.Name)
		}
		result.Removed = len(previous)
		result.RequiresReview = result.Added+result.Changed+result.Removed > 0
		encoded, err := common.Marshal(result)
		if err != nil {
			return err
		}
		return tx.SaveReceipt("mcp.discover", keyHash, agenttypes.MCPReceipt{RequestHash: requestHash, ResourceID: connectionID, Response: string(encoded)})
	})
	if agenttypes.NormalizeError(err).Code() == agenttypes.InvalidArgument && err != nil {
		err = service.recordFailure(ctx, workspaceID, fence, requestID, agenttypes.NewError(agenttypes.MCPDiscoveryInvalid, nil))
	}
	return probe, result, err
}

func (service *Service) recordFailure(ctx context.Context, workspaceID int64, fence agenttypes.MCPDiscoverySnapshot, requestID string, failure error) error {
	if ctx.Err() != nil {
		return failure
	}
	code := agenttypes.NormalizeError(failure).Code()
	switch code {
	case agenttypes.MCPAuthenticationFailed, agenttypes.MCPProtocolUnsupported, agenttypes.MCPDiscoveryInvalid, agenttypes.MCPEgressBlocked, agenttypes.ToolUpstreamError, agenttypes.StepTimeout:
		if err := service.available(); err != nil {
			return err
		}
		if err := service.repo.WithWorkspace(ctx, workspaceID, requestID, func(tx CatalogTransaction) error { _, err := tx.Check(fence, string(code)); return err }); err != nil {
			return err
		}
	}
	return failure
}

// Read and Write retain request-scoped authorization in the repository; callers
// cannot turn a metadata read into an administrator mutation.
func (service *Service) Read(ctx context.Context, workspaceID int64, apply func(CatalogTransaction) error) error {
	if err := service.available(); err != nil {
		return err
	}
	return service.repo.WithWorkspaceRead(ctx, workspaceID, apply)
}

func (service *Service) Write(ctx context.Context, workspaceID int64, requestID string, apply func(CatalogTransaction) error) error {
	if err := service.available(); err != nil {
		return err
	}
	return service.repo.WithWorkspace(ctx, workspaceID, requestID, apply)
}

func (service *Service) Validate(endpoint string) error {
	if service.connector == nil {
		return agenttypes.NewError(agenttypes.RuntimeUnavailable, nil)
	}
	return service.connector.Validate(endpoint)
}
