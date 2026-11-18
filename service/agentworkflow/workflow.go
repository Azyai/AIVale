// Package agentworkflow persists reusable DAGs and coordinates existing billed
// Agent Runs. It never invokes providers or maintains a second charging path.
package agentworkflow

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/pkg/agentresources"
	"github.com/QuantumNous/new-api/service/agent"
	definition "github.com/QuantumNous/new-api/service/agentdefinition/application"
	"github.com/QuantumNous/new-api/setting/agent_setting"
	agenttypes "github.com/QuantumNous/new-api/types/agent"
	"gorm.io/gorm"
)

type Definition struct {
	ID                 string                    `json:"id"`
	Name               string                    `json:"name"`
	Description        string                    `json:"description"`
	Revision           int64                     `json:"revision"`
	PublishedVersionID *string                   `json:"published_version_id"`
	Graph              *agenttypes.WorkflowGraph `json:"graph,omitempty"`
}
type SaveInput struct {
	Name             string                   `json:"name"`
	Description      string                   `json:"description"`
	ExpectedRevision int64                    `json:"expected_revision"`
	Graph            agenttypes.WorkflowGraph `json:"graph"`
}

func projectDefinition(row model.AgentWorkflow, content bool) (Definition, error) {
	result := Definition{ID: strconv.FormatInt(row.ID, 10), Name: row.Name, Description: row.Description, Revision: row.Revision}
	if row.PublishedVersionID != nil {
		id := strconv.FormatInt(*row.PublishedVersionID, 10)
		result.PublishedVersionID = &id
	}
	if content {
		var graph agenttypes.WorkflowGraph
		if err := common.UnmarshalJsonStr(row.GraphJSON, &graph); err != nil {
			return Definition{}, err
		}
		result.Graph = &graph
	}
	return result, nil
}

func List(ctx context.Context, db *gorm.DB, identity model.AuthSessionIdentity, workspaceID int64) ([]Definition, error) {
	access, err := agent.AuthorizeWorkspace(ctx, db, identity, workspaceID, agent.AgentRead)
	if err != nil {
		return nil, err
	}
	var rows []model.AgentWorkflow
	err = db.WithContext(ctx).Select("id", "name", "description", "revision", "published_version_id").Where("workspace_id = ? AND team_id = ?", workspaceID, access.Scope.TeamID).Order("updated_at DESC, id DESC").Limit(100).Find(&rows).Error
	if err != nil {
		return nil, model.AgentWorkflowError(err)
	}
	if _, err = agent.AuthorizeWorkspace(ctx, db, identity, workspaceID, agent.AgentRead); err != nil {
		return nil, err
	}
	items := make([]Definition, 0, len(rows))
	for _, row := range rows {
		item, _ := projectDefinition(row, false)
		items = append(items, item)
	}
	return items, nil
}
func Get(ctx context.Context, db *gorm.DB, identity model.AuthSessionIdentity, workspaceID, id int64) (Definition, error) {
	access, err := agent.AuthorizeWorkspace(ctx, db, identity, workspaceID, agent.AgentWrite)
	if err != nil {
		return Definition{}, err
	}
	var row model.AgentWorkflow
	err = db.WithContext(ctx).Where("id = ? AND workspace_id = ? AND team_id = ?", id, workspaceID, access.Scope.TeamID).Take(&row).Error
	if err != nil {
		return Definition{}, model.AgentWorkflowError(err)
	}
	if _, err = agent.AuthorizeWorkspace(ctx, db, identity, workspaceID, agent.AgentWrite); err != nil {
		return Definition{}, err
	}
	result, err := projectDefinition(row, true)
	return result, model.AgentWorkflowError(err)
}

func Save(ctx context.Context, db *gorm.DB, identity model.AuthSessionIdentity, workspaceID, id int64, input SaveInput, key string) (Definition, error) {
	if strings.TrimSpace(input.Name) == "" || len(input.Name) > 256 || len(input.Description) > 4096 || !utf8.ValidString(input.Name+input.Description) || strings.ContainsRune(input.Name+input.Description, 0) || input.ExpectedRevision < 0 || input.ExpectedRevision >= agenttypes.MaxSafeInteger {
		return Definition{}, agenttypes.NewInvalidArgument("name", "Invalid workflow name or revision")
	}
	// Drafts may have incomplete connections. Publication validates the DAG.
	if err := input.Graph.ValidateDraft(); err != nil {
		return Definition{}, err
	}
	for _, node := range input.Graph.Nodes {
		if len(node.ToolSteps) != 0 {
			return Definition{}, agenttypes.NewInvalidArgument("graph", "Tool snapshots are created by the server at publication")
		}
	}
	wire, err := common.Marshal(input.Graph)
	if err != nil || len(wire) > 48*1024 || len(input.Graph.Nodes) > 12 || len(input.Graph.Edges) > 32 {
		return Definition{}, agenttypes.NewInvalidArgument("graph", "Workflow exceeds its size limit")
	}
	var saved model.AgentWorkflow
	createKey, createIntent := "", ""
	if id == 0 {
		if len(key) < 16 || len(key) > 128 {
			return Definition{}, agenttypes.NewInvalidArgument("idempotency_key", "A request key is required")
		}
		for _, b := range []byte(key) {
			if b < 0x21 || b > 0x7e {
				return Definition{}, agenttypes.NewInvalidArgument("idempotency_key", "Invalid request key")
			}
		}
		scope, _ := common.Marshal([]any{workspaceID, identity.UserID, key})
		kh := sha256.Sum256(scope)
		createKey = hex.EncodeToString(kh[:])
		body, _ := common.Marshal(input)
		ih := sha256.Sum256(body)
		createIntent = hex.EncodeToString(ih[:])
	}
	err = model.WithAgentWorkspaceWriteFacts(db.WithContext(ctx), identity, workspaceID, func(tx *gorm.DB, facts *model.AgentWorkspaceWriteFacts) error {
		if err := agent.AuthorizeLockedAgentDraft(facts); err != nil {
			return err
		}
		if err := validateResourceAccess(tx, facts.UserID, workspaceID, facts.TeamID, input.Graph); err != nil {
			return err
		}
		now := time.Now().UnixMilli()
		if id == 0 {
			err := tx.Where("creation_hash = ? AND workspace_id = ? AND created_by = ?", createKey, workspaceID, facts.UserID).Take(&saved).Error
			if err == nil {
				if saved.CreationIntent != createIntent {
					return agenttypes.NewError(agenttypes.IdempotencyConflict, nil)
				}
				return nil
			}
			if !errors.Is(err, gorm.ErrRecordNotFound) {
				return err
			}
			if input.ExpectedRevision != 0 {
				return agenttypes.NewError(agenttypes.DraftRevisionConflict, nil)
			}
			saved = model.AgentWorkflow{CreationHash: createKey, CreationIntent: createIntent, WorkspaceID: workspaceID, TeamID: facts.TeamID, CreatedBy: facts.UserID, Name: strings.TrimSpace(input.Name), Description: input.Description, GraphJSON: string(wire), Revision: 1, CreatedAt: now, UpdatedAt: now}
			return tx.Create(&saved).Error
		}
		row, err := model.LockAgentWorkflow(tx, facts, id)
		if err != nil {
			return err
		}
		if row.Revision != input.ExpectedRevision {
			return agenttypes.NewError(agenttypes.DraftRevisionConflict, nil)
		}
		row.Name, row.Description, row.GraphJSON, row.Revision, row.UpdatedAt = strings.TrimSpace(input.Name), input.Description, string(wire), row.Revision+1, now
		// A saved revision must be published before it can be run from the
		// editor. Existing immutable releases and their history remain intact.
		row.PublishedVersionID = nil
		if err := tx.Model(&model.AgentWorkflow{}).Where("id = ? AND revision = ?", id, input.ExpectedRevision).Updates(map[string]any{"name": row.Name, "description": row.Description, "graph_json": row.GraphJSON, "revision": row.Revision, "published_version_id": nil, "updated_at": now}).Error; err != nil {
			return err
		}
		saved = *row
		return nil
	})
	if err != nil {
		return Definition{}, model.AgentWorkflowError(err)
	}
	return projectDefinition(saved, true)
}

func validateReferences(ctx context.Context, tx *gorm.DB, facts *model.AgentWorkspaceWriteFacts, graph agenttypes.WorkflowGraph) (int64, error) {
	nodes, budget, err := graph.Validate()
	if err != nil {
		return 0, err
	}
	if err := validateResourceAccess(tx, facts.UserID, facts.Workspace.ID, facts.TeamID, graph); err != nil {
		return 0, err
	}
	if budget > facts.Workspace.MaxRunBudgetQuota {
		return 0, agenttypes.NewError(agenttypes.BudgetExceeded, nil)
	}
	for _, node := range nodes {
		if node.Kind == "knowledge" {
			id, _ := strconv.ParseInt(node.KnowledgeBaseID, 10, 64)
			if err := model.ValidateAgentKnowledgeReferences(tx, model.AgentScope{WorkspaceID: facts.Workspace.ID, TeamID: facts.TeamID}, []int64{id}); err != nil {
				return 0, model.AgentWorkflowError(err)
			}
		}
		if node.Kind != "agent" && node.Kind != "router" {
			continue
		}
		var version model.AgentVersion
		err := tx.Table("ag_agent_versions AS v").Joins("JOIN ag_agents AS a ON a.id = v.agent_id AND a.workspace_id = v.workspace_id AND a.team_id = v.team_id").
			Where("v.id = ? AND v.agent_id = ? AND v.workspace_id = ? AND v.team_id = ? AND v.version_kind = ? AND v.revoked_at IS NULL AND a.status = ? AND a.archived_at IS NULL", node.VersionID, node.AgentID, facts.Workspace.ID, facts.TeamID, "release", "active").Select("v.*").Take(&version).Error
		if err != nil {
			return 0, agenttypes.NewInvalidArgument("graph", "Choose an available published Agent version for each Agent node")
		}
		config, err := definition.DecodeVersionConfiguration(definition.StoredVersionConfiguration{ConfigJSON: version.ConfigJSON, ConfigHash: version.ConfigHash, InputSchemaJSON: version.InputSchemaJSON, OutputSchemaJSON: version.OutputSchemaJSON}, agent.AgentDraftGatewayLimits())
		if err != nil {
			return 0, err
		}
		limit, _ := strconv.ParseInt(config.Limits.MaxCostQuota, 10, 64)
		if err := model.AuthorizeAgentInstructionSkills(tx, facts.UserID, facts.Workspace.ID, facts.TeamID, config.InstructionSkills); err != nil {
			return 0, err
		}
		nodeLimit, _ := strconv.ParseInt(node.BudgetQuota, 10, 64)
		if nodeLimit > limit {
			return 0, agenttypes.NewInvalidArgument("graph", "Node budget must not exceed its published Agent budget")
		}
		selectedModel := config.ModelPolicy.Model
		if node.Model != "" {
			selectedModel = node.Model
		}
		policy, err := agent.ReadLockedAgentPublicationPolicy(ctx, tx, facts, selectedModel)
		if err != nil {
			return 0, err
		}
		if !policy.ModelAvailable {
			return 0, agenttypes.NewInvalidArgument("graph.nodes."+node.ID+".model", "Choose an available model for this node")
		}
	}
	return budget, nil
}

func Publish(ctx context.Context, db *gorm.DB, identity model.AuthSessionIdentity, workspaceID, id, revision int64) (Definition, error) {
	var saved model.AgentWorkflow
	err := model.WithAgentWorkspaceWriteFacts(db.WithContext(ctx), identity, workspaceID, func(tx *gorm.DB, facts *model.AgentWorkspaceWriteFacts) error {
		if err := agent.AuthorizeLockedAgentPublish(facts); err != nil {
			return err
		}
		row, err := model.LockAgentWorkflow(tx, facts, id)
		if err != nil {
			return err
		}
		if row.Revision != revision {
			return agenttypes.NewError(agenttypes.DraftRevisionConflict, nil)
		}
		var graph agenttypes.WorkflowGraph
		if err := common.UnmarshalJsonStr(row.GraphJSON, &graph); err != nil {
			return err
		}
		budget, err := validateReferences(ctx, tx, facts, graph)
		if err != nil {
			return err
		}
		var version model.AgentWorkflowVersion
		err = tx.Where("workflow_id = ? AND source_revision = ?", id, revision).Take(&version).Error
		if errors.Is(err, gorm.ErrRecordNotFound) {
			for index := range graph.Nodes {
				node := &graph.Nodes[index]
				if node.Kind == "tool" {
					resource, err := model.ResolveAgentResource(tx, facts.UserID, workspaceID, facts.TeamID, node.ToolID, "tool")
					if err != nil {
						return err
					}
					if _, bundled := agentresources.Lookup(node.ToolID); !bundled {
						node.ToolSteps = append([]string(nil), resource.ToolSteps...)
					}
				}
				if node.Kind != "agent" && node.Kind != "router" {
					continue
				}
				var source model.AgentVersion
				if err := tx.Where("id = ? AND agent_id = ? AND workspace_id = ? AND team_id = ?", node.VersionID, node.AgentID, workspaceID, facts.TeamID).Take(&source).Error; err != nil {
					return err
				}
				config, err := definition.DecodeVersionConfiguration(definition.StoredVersionConfiguration{ConfigJSON: source.ConfigJSON, ConfigHash: source.ConfigHash, InputSchemaJSON: source.InputSchemaJSON, OutputSchemaJSON: source.OutputSchemaJSON}, agent.AgentDraftGatewayLimits())
				if err != nil {
					return err
				}
				if node.Model == "" {
					node.Model = config.ModelPolicy.Model
				}
				if node.Model == config.ModelPolicy.Model && len(node.Skills) == 0 {
					continue
				}
				config.ModelPolicy.Model = node.Model
				// Freeze Skill content into the same immutable configuration as
				// the selected model. Later catalog changes cannot alter a release.
				for _, skillID := range node.Skills {
					inherited := false
					for _, attached := range config.InstructionSkills {
						if attached.ID == skillID {
							inherited = true
							break
						}
					}
					if inherited {
						continue
					}
					skill, err := model.ResolveAgentResource(tx, facts.UserID, workspaceID, facts.TeamID, skillID, "skill")
					if err != nil {
						return err
					}
					if strings.HasPrefix(skill.ID, "user-") {
						// Keep the resource identity so broker admission can recheck
						// current sharing after this immutable variant is created.
						config.InstructionSkills = append(config.InstructionSkills, agenttypes.AgentInstructionSkill{ID: skill.ID, Name: skill.Name, Version: skill.Version, Instruction: skill.Instruction})
					} else {
						config.Instructions += "\n\nSkill: " + skill.Name + "\n" + skill.Instruction
					}
				}
				wire, err := common.Marshal(config)
				if err != nil {
					return err
				}
				// Decode the new snapshot through the same configuration validator
				// used for ordinary publication before granting a release identity.
				digest := sha256.Sum256(wire)
				if _, err := definition.DecodeVersionConfiguration(definition.StoredVersionConfiguration{ConfigJSON: string(wire), ConfigHash: hex.EncodeToString(digest[:]), InputSchemaJSON: source.InputSchemaJSON, OutputSchemaJSON: source.OutputSchemaJSON}, agent.AgentDraftGatewayLimits()); err != nil {
					return err
				}
				variant, err := model.AppendWorkflowAgentVersion(tx, facts, source, string(wire), id, revision, node.ID)
				if err != nil {
					return err
				}
				node.VersionID = strconv.FormatInt(variant.ID, 10)
			}
			frozenWire, encodeErr := common.Marshal(graph)
			if encodeErr != nil {
				return encodeErr
			}
			version = model.AgentWorkflowVersion{WorkflowID: id, SourceRevision: revision, WorkspaceID: workspaceID, TeamID: facts.TeamID, CreatedBy: facts.UserID, GraphJSON: string(frozenWire), BudgetQuota: budget, CreatedAt: time.Now().UnixMilli()}
			err = tx.Create(&version).Error
		}
		if err != nil {
			return err
		}
		row.PublishedVersionID = &version.ID
		if err := tx.Model(&model.AgentWorkflow{}).Where("id = ?", id).Update("published_version_id", version.ID).Error; err != nil {
			return err
		}
		saved = *row
		return nil
	})
	if err != nil {
		return Definition{}, model.AgentWorkflowError(err)
	}
	return projectDefinition(saved, true)
}

type StartInput struct {
	VersionID      string `json:"version_id"`
	FundingTokenID string `json:"funding_token_id"`
	Input          string `json:"input"`
}

func Start(ctx context.Context, db *gorm.DB, identity model.AuthSessionIdentity, workspaceID, workflowID int64, input StartInput, key string) (string, error) {
	versionID, e1 := strconv.ParseInt(input.VersionID, 10, 64)
	var tokenID int64
	var e2 error
	if input.FundingTokenID != "" {
		tokenID, e2 = strconv.ParseInt(input.FundingTokenID, 10, 64)
	}
	if e1 != nil || e2 != nil || versionID < 1 || tokenID < 0 || input.FundingTokenID != "" && tokenID == 0 || len(key) < 16 || len(key) > 128 || strings.TrimSpace(input.Input) == "" || len(input.Input) > 12000 || !utf8.ValidString(input.Input) || strings.ContainsRune(input.Input, 0) {
		return "", agenttypes.NewInvalidArgument("input", "Choose a published workflow and task of up to 12000 bytes")
	}
	for _, b := range []byte(key) {
		if b < 0x21 || b > 0x7e {
			return "", agenttypes.NewInvalidArgument("idempotency_key", "Invalid request key")
		}
	}
	if !agent_setting.Snapshot().WorkerEnabled {
		return "", agenttypes.NewError(agenttypes.RuntimeUnavailable, nil)
	}
	wire, _ := common.Marshal(struct {
		WorkflowID int64
		Input      StartInput
	}{workflowID, input})
	kh, ih := sha256.Sum256([]byte(key)), sha256.Sum256(wire)
	keyHash, intentHash := hex.EncodeToString(kh[:]), hex.EncodeToString(ih[:])
	var run model.AgentWorkflowRun
	err := model.WithAgentWorkspaceWriteFacts(db.WithContext(ctx), identity, workspaceID, func(tx *gorm.DB, facts *model.AgentWorkspaceWriteFacts) error {
		if err := agent.AuthorizeLockedAgentDraft(facts); err != nil {
			return err
		}
		err := tx.Where("workspace_id = ? AND created_by = ? AND key_hash = ?", workspaceID, facts.UserID, keyHash).Take(&run).Error
		if err == nil {
			if run.IntentHash != intentHash {
				return agenttypes.NewError(agenttypes.IdempotencyConflict, nil)
			}
			return nil
		}
		if !errors.Is(err, gorm.ErrRecordNotFound) {
			return err
		}
		if _, err := model.LockAgentWorkflow(tx, facts, workflowID); err != nil {
			return err
		}
		var version model.AgentWorkflowVersion
		if err := tx.Where("id = ? AND workflow_id = ? AND workspace_id = ? AND team_id = ?", versionID, workflowID, workspaceID, facts.TeamID).Take(&version).Error; err != nil {
			return err
		}
		var graph agenttypes.WorkflowGraph
		if err := common.UnmarshalJsonStr(version.GraphJSON, &graph); err != nil {
			return err
		}
		if _, err := validateReferences(ctx, tx, facts, graph); err != nil {
			return err
		}
		if tokenID == 0 {
			var user model.User
			if err := tx.Select("id", "status", "quota").Where("id = ? AND deleted_at IS NULL", facts.UserID).Take(&user).Error; err != nil {
				return err
			}
			if user.Status != common.UserStatusEnabled || user.Quota <= 0 {
				return agenttypes.NewError(agenttypes.FundingUnavailable, nil)
			}
		} else {
			var token model.Token
			if err := tx.Select("id", "status", "expired_time", "remain_quota", "unlimited_quota").Where("id = ? AND team_id IN ? AND user_id = ? AND deleted_at IS NULL", tokenID, []int64{0, facts.TeamID}, facts.UserID).Take(&token).Error; err != nil {
				return agenttypes.NewError(agenttypes.FundingUnavailable, nil)
			}
			if token.Status != common.TokenStatusEnabled || token.ExpiredTime != -1 && token.ExpiredTime <= time.Now().Unix() || !token.UnlimitedQuota && token.RemainQuota <= 0 {
				return agenttypes.NewError(agenttypes.FundingUnavailable, nil)
			}
		}
		var active int64
		if err := tx.Model(&model.AgentWorkflowRun{}).Where("workspace_id = ? AND status IN ?", workspaceID, []string{"running", "cancelling"}).Count(&active).Error; err != nil {
			return err
		}
		if active >= 4 {
			return agenttypes.NewError(agenttypes.ConcurrencyLimit, nil)
		}
		states := map[string]agenttypes.WorkflowNodeState{}
		for _, node := range graph.Nodes {
			status := "pending"
			if node.Kind == "start" {
				status = "succeeded"
			}
			states[node.ID] = agenttypes.WorkflowNodeState{Status: status}
		}
		stateJSON, _ := common.Marshal(states)
		now := time.Now().UnixMilli()
		run = model.AgentWorkflowRun{SiteID: facts.SiteID, WorkflowID: workflowID, VersionID: versionID, WorkspaceID: workspaceID, TeamID: facts.TeamID, CreatedBy: facts.UserID, KeyHash: keyHash, IntentHash: intentHash, FundingTokenID: tokenID, SessionID: identity.SessionID, SessionVersion: identity.SessionVersion, UserAuthVersion: identity.UserAuthVersion, Input: input.Input, StateJSON: string(stateJSON), Status: "running", CreatedAt: now, UpdatedAt: now, DeadlineAt: now + 30*60*1000}
		return tx.Create(&run).Error
	})
	if err != nil {
		return "", model.AgentWorkflowError(err)
	}
	return strconv.FormatInt(run.ID, 10), nil
}
