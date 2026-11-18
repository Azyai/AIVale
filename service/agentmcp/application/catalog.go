package application

import (
	"context"

	agenttypes "github.com/QuantumNous/new-api/types/agent"
)

// CatalogRepository is the persistence seam. Network discovery, credentials
// consumption and tool execution are separate capabilities and are not implied
// by possession of this interface.
type CatalogRepository interface {
	WithWorkspace(context.Context, int64, string, func(CatalogTransaction) error) error
	WithWorkspaceRead(context.Context, int64, func(CatalogTransaction) error) error
}

type CatalogTransaction interface {
	Connections(after int64, limit int) ([]agenttypes.MCPConnection, error)
	Connection(id int64) (agenttypes.MCPConnection, error)
	Create(agenttypes.MCPConnectionConfig) (agenttypes.MCPConnection, error)
	Update(id, expectedRevision int64, config agenttypes.MCPConnectionConfig) (agenttypes.MCPConnection, error)
	SetEnabled(id, expectedRevision int64, enabled bool) (agenttypes.MCPConnection, error)
	Sync(agenttypes.MCPDiscoverySnapshot) (agenttypes.MCPConnection, error)
	Tools(connectionID int64) ([]agenttypes.MCPTool, error)
	SetToolPolicy(connectionID, toolID, expectedRevision int64, enabled bool, risk string) (agenttypes.MCPTool, error)
	Bindings(versionID int64, validateCurrent bool) ([]agenttypes.MCPToolBinding, error)
	CredentialVersion(connectionID int64) (int64, error)
	Check(agenttypes.MCPDiscoverySnapshot, string) (agenttypes.MCPConnection, error)
	Receipt(operation, keyHash string) (*agenttypes.MCPReceipt, error)
	SaveReceipt(operation, keyHash string, receipt agenttypes.MCPReceipt) error
}
