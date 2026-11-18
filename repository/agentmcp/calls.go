package agentmcp

import (
	"context"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/service/agentmcp/application"
	agenttypes "github.com/QuantumNous/new-api/types/agent"
	"gorm.io/gorm"
	"gorm.io/gorm/logger"
)

var _ application.CallRepository = (*Repository)(nil)

func (repo *Repository) AdmitCall(ctx context.Context, workspaceID, connectionID, toolID int64, input agenttypes.MCPCallRequest, keyHash, requestHash, requestID string) (agenttypes.MCPCall, agenttypes.MCPCallTicket, bool, error) {
	var result agenttypes.MCPCall
	var ticket agenttypes.MCPCallTicket
	var replay bool
	err := repo.WithWorkspace(ctx, workspaceID, requestID, func(catalog application.CatalogTransaction) error {
		tx := catalog.(*catalogTransaction)
		row, connection, tool, reused, err := model.AdmitAgentMCPCall(tx.db, tx.facts, connectionID, toolID, input, keyHash, requestHash)
		if err != nil {
			return err
		}
		result, err = model.ProjectAgentMCPCall(row)
		replay = reused
		if err != nil || replay {
			return err
		}
		version, err := tx.CredentialVersion(connectionID)
		if err != nil {
			return err
		}
		ticket = agenttypes.MCPCallTicket{ID: row.ID, WorkspaceID: workspaceID, TeamID: row.TeamID, ActorID: row.CreatedBy, DeadlineAt: row.DeadlineAt, Fence: row.Fence,
			Connection: connectionMetadata(connection), Tool: toolMetadata(tool), CredentialVersion: version}
		// The admission row is also the immutable approval receipt: actor, exact
		// request digest, schema, target and deadline are committed together.
		return nil
	})
	return result, ticket, replay, err
}

// DispatchCall is the last authorization check immediately before tools/call.
// It commits the dispatch marker before any external action can occur.
func (repo *Repository) DispatchCall(ctx context.Context, ticket agenttypes.MCPCallTicket) error {
	return repo.WithWorkspace(ctx, ticket.WorkspaceID, "", func(catalog application.CatalogTransaction) error {
		tx := catalog.(*catalogTransaction)
		row, err := model.ReadAgentMCPCall(tx.db, tx.facts, ticket.Connection.ID, ticket.ID)
		if err != nil {
			return err
		}
		now := time.Now().UnixMilli()
		if row.Fence != ticket.Fence || row.CreatedBy != tx.facts.UserID || row.Status != "running" || row.DispatchedAt != nil || row.DeadlineAt <= now {
			return agenttypes.NewError(agenttypes.InvalidState, nil)
		}
		connection, err := model.LockAgentMCPConnection(tx.db, tx.facts, ticket.Connection.ID)
		if err != nil {
			return err
		}
		if _, err := model.ValidateAgentMCPCallTarget(tx.db, tx.facts, connection, ticket.Tool.ID, ticket.Connection.Revision, ticket.Tool.Revision, ticket.Tool.SchemaHash); err != nil {
			return err
		}
		version, err := tx.CredentialVersion(connection.ID)
		if err != nil {
			return err
		}
		if version != ticket.CredentialVersion {
			return agenttypes.NewError(agenttypes.DraftRevisionConflict, nil)
		}
		return tx.db.Model(&model.AgentMCPCall{}).Where("id = ? AND fence = ? AND dispatched_at IS NULL", row.ID, row.Fence).Update("dispatched_at", now).Error
	})
}

// FinishCall accepts only the private ticket allocated by admission. It may
// record a receipt after the user's session is revoked, but never reads it back
// to that user. Every public read below rechecks the current management session.
func (repo *Repository) FinishCall(ctx context.Context, ticket agenttypes.MCPCallTicket, status string, result *agenttypes.MCPCallResult, code *string) error {
	if ticket.ID <= 0 || len(ticket.Fence) != 64 || (status != "succeeded" && status != "failed" && status != "unknown") || (status == "succeeded") != (result != nil) {
		return agenttypes.NewError(agenttypes.InternalError, nil)
	}
	encoded := []byte{}
	var err error
	if result != nil {
		encoded, err = common.Marshal(result)
		if err != nil || len(encoded) > 64*1024 {
			return agenttypes.NewError(agenttypes.InternalError, nil)
		}
	}
	now := time.Now().UnixMilli()
	update := repo.db.Session(&gorm.Session{Context: ctx, Logger: logger.Discard}).Model(&model.AgentMCPCall{}).
		Where("id = ? AND workspace_id = ? AND team_id = ? AND created_by = ? AND fence = ? AND status = ? AND deadline_at > ?", ticket.ID, ticket.WorkspaceID, ticket.TeamID, ticket.ActorID, ticket.Fence, "running", now).
		Updates(map[string]any{"status": status, "result_json": string(encoded), "error_code": code, "finished_at": now})
	if update.Error != nil {
		return agenttypes.NewError(agenttypes.InternalError, nil)
	}
	// An expired ticket remains conservatively unknown. It is never revived.
	return nil
}

func (repo *Repository) Calls(ctx context.Context, workspaceID, connectionID, after int64, limit int) ([]agenttypes.MCPCall, error) {
	result := []agenttypes.MCPCall{}
	if after < 0 || limit < 1 || limit > 100 {
		return nil, agenttypes.NewError(agenttypes.InvalidArgument, nil)
	}
	// Calls may contain private output: use the administrator permission, not
	// the broader catalog-read permission, even for a GET.
	err := repo.WithWorkspace(ctx, workspaceID, "", func(catalog application.CatalogTransaction) error {
		tx := catalog.(*catalogTransaction)
		if _, err := tx.Connection(connectionID); err != nil {
			return err
		}
		var rows []model.AgentMCPCall
		if err := tx.db.Where("workspace_id = ? AND team_id = ? AND connection_id = ? AND id > ?", workspaceID, tx.facts.TeamID, connectionID, after).Order("id ASC").Limit(limit).Find(&rows).Error; err != nil {
			return err
		}
		for i := range rows {
			item, err := model.ProjectAgentMCPCall(&rows[i])
			if err != nil {
				return err
			}
			result = append(result, item)
		}
		return nil
	})
	return result, err
}

func (repo *Repository) Call(ctx context.Context, workspaceID, connectionID, callID int64) (agenttypes.MCPCall, error) {
	var result agenttypes.MCPCall
	err := repo.WithWorkspace(ctx, workspaceID, "", func(catalog application.CatalogTransaction) error {
		tx := catalog.(*catalogTransaction)
		if _, err := tx.Connection(connectionID); err != nil {
			return err
		}
		row, err := model.ReadAgentMCPCall(tx.db, tx.facts, connectionID, callID)
		if err != nil {
			return err
		}
		result, err = model.ProjectAgentMCPCall(row)
		return err
	})
	return result, err
}
