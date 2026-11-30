package agentworkflow

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
	runrepository "github.com/QuantumNous/new-api/repository/agentrun"
	"github.com/QuantumNous/new-api/service/agent"
	runapplication "github.com/QuantumNous/new-api/service/agentrun/application"
	"github.com/QuantumNous/new-api/setting/agent_setting"
	agenttypes "github.com/QuantumNous/new-api/types/agent"
	"gorm.io/gorm"
	"gorm.io/gorm/logger"
)

type plannedChild struct {
	root  model.AgentWorkflowRun
	node  agenttypes.WorkflowNode
	input []byte
}

func RunScheduler(ctx context.Context, db *gorm.DB) error {
	ticker := time.NewTicker(time.Second)
	defer ticker.Stop()
	for {
		if err := Tick(ctx, db); err != nil && ctx.Err() == nil {
			common.SysError("Workflow scheduler reconciliation pending")
		}
		select {
		case <-ctx.Done():
			return nil
		case <-ticker.C:
		}
	}
}

// Tick can run concurrently on several workers. Workspace row locks and the
// atomic parent-child attachment prevent duplicated logical node executions.
func Tick(ctx context.Context, db *gorm.DB) error {
	db = db.Session(&gorm.Session{Context: ctx, Logger: logger.Discard})
	var roots []model.AgentWorkflowRun
	if err := db.Where("status IN ?", []string{"running", "cancelling"}).Order("updated_at, id").Limit(16).Find(&roots).Error; err != nil {
		return err
	}
	for _, root := range roots {
		_, authErr := agent.AuthorizeWorkspace(ctx, db, root.Identity(), root.WorkspaceID, agent.AgentWrite)
		failure := ""
		if authErr != nil {
			var problem *agenttypes.Error
			if !errors.As(authErr, &problem) {
				return authErr
			}
			if problem.Code() == agenttypes.InternalError {
				return authErr
			}
			failure = string(agenttypes.PermissionDenied)
		}
		if root.DeadlineAt <= time.Now().UnixMilli() {
			failure = string(agenttypes.StepTimeout)
		}
		children, err := advance(ctx, db, root.ID, failure)
		if err != nil {
			return err
		}
		if !agent_setting.CanClaimNewWork() {
			continue
		}
		for _, child := range children {
			agentID, _ := strconv.ParseInt(child.node.AgentID, 10, 64)
			versionID, _ := strconv.ParseInt(child.node.VersionID, 10, 64)
			budget, _ := strconv.ParseInt(child.node.BudgetQuota, 10, 64)
			key := fmt.Sprintf("workflow-%d-node-%s", child.root.ID, child.node.ID)
			_, err := runapplication.AdmitRun(ctx, child.root.WorkspaceID, agentID, runapplication.RunAdmissionInput{VersionID: versionID, FundingTokenID: child.root.FundingTokenID, InputJSON: child.input, IdempotencyKey: key, Limits: runapplication.RunAdmissionLimits{BudgetQuota: &budget}}, key,
				runrepository.NewWorkflowAdmissionRepository(db, child.root.Identity(), child.root.ID, child.node.ID))
			if err == nil {
				continue
			}
			var problem *agenttypes.Error
			if !errors.As(err, &problem) {
				return err
			}
			// Admission may have committed despite a lost receipt. Never turn an
			// uncertain response into a second node: reread persisted attachment.
			if problem.Code() == agenttypes.InternalError || problem.Code() == agenttypes.ConcurrencyLimit || problem.Code() == agenttypes.RequestInProgress {
				continue
			}
			if _, err := advance(ctx, db, root.ID, string(problem.Code())); err != nil {
				return err
			}
			break
		}
	}
	return nil
}

func readGraphChildren(tx *gorm.DB, root *model.AgentWorkflowRun) (agenttypes.WorkflowGraph, map[string]agenttypes.WorkflowNodeState, map[int64]model.AgentRun, error) {
	var version model.AgentWorkflowVersion
	if err := tx.Where("id = ? AND workspace_id = ? AND team_id = ? AND workflow_id = ?", root.VersionID, root.WorkspaceID, root.TeamID, root.WorkflowID).Take(&version).Error; err != nil {
		return agenttypes.WorkflowGraph{}, nil, nil, err
	}
	var graph agenttypes.WorkflowGraph
	if err := common.UnmarshalJsonStr(version.GraphJSON, &graph); err != nil {
		return graph, nil, nil, err
	}
	states, err := root.States()
	if err != nil {
		return graph, nil, nil, err
	}
	ids := []int64{}
	for _, state := range states {
		if state.RunID > 0 {
			ids = append(ids, state.RunID)
		}
	}
	children := map[int64]model.AgentRun{}
	if len(ids) > 0 {
		var rows []model.AgentRun
		if err := tx.Where("id IN ? AND workspace_id = ? AND team_id = ? AND created_by = ? AND funding_token_id = ?", ids, root.WorkspaceID, root.TeamID, root.CreatedBy, root.FundingTokenID).Find(&rows).Error; err != nil {
			return graph, nil, nil, err
		}
		if len(rows) != len(ids) {
			return graph, nil, nil, model.ErrAgentRunInvalid
		}
		for _, child := range rows {
			children[child.ID] = child
		}
	}
	return graph, states, children, nil
}

func childText(child model.AgentRun) string {
	if child.Status != model.AgentRunStatusSucceeded || child.ResultJSON == nil {
		return ""
	}
	var output struct {
		Text string `json:"text"`
	}
	if common.UnmarshalJsonStr(*child.ResultJSON, &output) != nil {
		return ""
	}
	return output.Text
}

// dependencyInputs waits for every incoming branch to resolve. A skipped
// branch contributes no data; join/output concatenate the selected results.
func dependencyInputs(nodeID string, graph agenttypes.WorkflowGraph, states map[string]agenttypes.WorkflowNodeState, outputs map[string]string) (bool, []string) {
	inputs := []string{}
	for _, edge := range graph.Edges {
		if edge.Target != nodeID {
			continue
		}
		parent := states[edge.Source]
		if parent.Status != "succeeded" && parent.Status != "skipped" {
			return false, nil
		}
		if parent.Status == "skipped" || edge.Route != "" && !slices.Contains(parent.Routes, edge.Route) {
			continue
		}
		inputs = append(inputs, outputs[edge.Source])
	}
	return true, inputs
}

func advanceWorkflow(ctx context.Context, db *gorm.DB, id int64, failure string, searches *workflowSearchPass) ([]plannedChild, error) {
	planned := []plannedChild{}
	err := withKnowledgeWorkflowRun(ctx, db, id, failure, func(tx *gorm.DB, root *model.AgentWorkflowRun) error {
		if root.Status != "running" && root.Status != "cancelling" {
			return nil
		}
		graph, states, children, err := readGraphChildren(tx, root)
		if err != nil {
			return err
		}
		ordered, _, err := graph.Validate()
		if err != nil {
			return err
		}
		if failure == "" && root.Status == "running" {
			if err := validateResourceAccess(tx, root.CreatedBy, root.WorkspaceID, root.TeamID, graph); err != nil {
				var problem *agenttypes.Error
				if !errors.As(err, &problem) || problem.Code() == agenttypes.InternalError {
					return err
				}
				failure = string(agenttypes.PermissionDenied)
			}
		}
		if failure != "" && root.Status == "running" {
			root.Status = "cancelling"
			root.ErrorCode = failure
		}
		outputs := map[string]string{}
		for _, node := range ordered {
			state := states[node.ID]
			if (node.Kind == "tool" || node.Kind == "knowledge") && state.Status == "succeeded" {
				outputs[node.ID] = state.Output
			}
			if node.Kind == "start" {
				outputs[node.ID] = root.Input
				continue
			}
			if state.RunID > 0 {
				child := children[state.RunID]
				state.Status = child.Status
				if child.Status == "succeeded" {
					outputs[node.ID] = childText(child)
					if node.Kind == "router" {
						var route struct {
							Routes []string `json:"routes"`
						}
						if common.UnmarshalJsonStr(outputs[node.ID], &route) != nil || len(route.Routes) == 0 || len(route.Routes) > 12 {
							root.Status = "cancelling"
							root.ErrorCode = string(agenttypes.InvalidState)
							state.Status = "failed"
						} else {
							allowed := map[string]bool{}
							for _, edge := range graph.Edges {
								if edge.Source == node.ID {
									allowed[edge.Route] = true
								}
							}
							for _, selection := range route.Routes {
								if !allowed[selection] {
									root.Status = "cancelling"
									root.ErrorCode = string(agenttypes.InvalidState)
									state.Status = "failed"
								}
							}
							state.Routes = route.Routes
						}
					}
				} else if model.IsAgentRunTerminal(child.Status) && root.Status == "running" {
					root.Status = "cancelling"
					if root.ErrorCode == "" {
						root.ErrorCode = string(agenttypes.DependencyUnavailable)
						if child.ErrorCode != nil {
							root.ErrorCode = *child.ErrorCode
						}
					}
				}
				states[node.ID] = state
			}
			ready, inputs := dependencyInputs(node.ID, graph, states, outputs)
			if !ready {
				continue
			}
			resolved := ""
			needsInput := root.Status == "running" && len(inputs) > 0 && (state.Status == "pending" || state.Status == "ready")
			if needsInput || (node.Kind == "join" || node.Kind == "output" || node.Kind == "review") && state.Status == "succeeded" {
				var inputErr error
				resolved, inputErr = node.ResolveInput(root.Input, inputs, outputs, states)
				if inputErr != nil {
					state.Status = "failed"
					state.ErrorCode = string(agenttypes.InvalidState)
					var problem *agenttypes.Error
					if errors.As(inputErr, &problem) {
						state.ErrorCode = string(problem.Code())
					}
					states[node.ID] = state
					root.Status = "cancelling"
					root.ErrorCode = state.ErrorCode
					continue
				}
			}
			if state.Status == "pending" || state.Status == "ready" {
				if len(inputs) == 0 || root.Status != "running" {
					state.Status = "skipped"
				} else if node.Kind == "review" {
					state.Status = "waiting_review"
					digest := sha256.Sum256([]byte(resolved))
					state.ReviewHash = hex.EncodeToString(digest[:])
				} else if (node.Kind == "tool" || node.Kind == "knowledge") && root.Status == "running" && agent_setting.CanClaimNewWork() {
					var result string
					var toolErr error
					if node.Kind == "knowledge" {
						var deferred bool
						result, deferred, toolErr = retrieveKnowledge(ctx, tx, root, node, resolved, searches)
						if deferred {
							continue
						}
					} else {
						result, toolErr = executeWorkflowTool(node, resolved)
					}
					if toolErr != nil {
						state.Status = "failed"
						state.ErrorCode = string(agenttypes.InvalidArgument)
						var problem *agenttypes.Error
						if errors.As(toolErr, &problem) {
							state.ErrorCode = string(problem.Code())
						}
						root.Status = "cancelling"
						root.ErrorCode = state.ErrorCode
					} else {
						state.Status = "succeeded"
						state.Output = result
						states[node.ID] = state
						wire, encodeErr := common.Marshal(states)
						// Keep room for later node states and cancellation under the
						// existing 16KB state journal bound. Oversize is terminal.
						if encodeErr != nil || len(wire) > 12000 {
							state.Status = "failed"
							state.Output = ""
							state.ErrorCode = string(agenttypes.PayloadTooLarge)
							root.Status = "cancelling"
							root.ErrorCode = state.ErrorCode
						} else {
							outputs[node.ID] = result
						}
					}
				} else if node.Kind == "join" || node.Kind == "output" {
					state.Status = "succeeded"
					outputs[node.ID] = resolved
				} else {
					state.Status = "ready"
				}
				states[node.ID] = state
			}
			if (node.Kind == "join" || node.Kind == "output" || node.Kind == "review") && state.Status == "succeeded" {
				if node.Kind == "review" {
					digest := sha256.Sum256([]byte(resolved))
					if state.Decision != "approve" || state.ReviewHash != hex.EncodeToString(digest[:]) {
						root.Status = "cancelling"
						root.ErrorCode = string(agenttypes.InvalidState)
						continue
					}
				}
				outputs[node.ID] = resolved
			}
			if state.Status == "ready" && root.Status == "running" && (node.Kind == "agent" || node.Kind == "router") {
				text := root.Input + "\n\nTask for this Agent:\n" + node.Task + "\n\nUpstream results:\n" + strings.Join(inputs, "\n\n")
				if node.InputTemplate != nil {
					text = "Task for this Agent:\n" + node.Task + "\n\nSelected input:\n" + resolved
				}
				if node.Kind == "router" {
					labels := []string{}
					for _, edge := range graph.Edges {
						if edge.Source == node.ID {
							labels = append(labels, edge.Route)
						}
					}
					encoded, _ := common.Marshal(labels)
					text += "\nReturn only a JSON object with a routes array selecting one or more of these labels: " + string(encoded)
				}
				input, _ := common.Marshal(map[string]string{"text": text})
				if len(input) > 32*1024 {
					root.Status = "cancelling"
					root.ErrorCode = string(agenttypes.PayloadTooLarge)
				} else {
					planned = append(planned, plannedChild{root: *root, node: node, input: input})
				}
			}
			if node.Kind == "output" && state.Status == "succeeded" && root.Status == "running" {
				root.Status = "succeeded"
			}
		}
		if root.Status == "cancelling" {
			planned = nil
			pending := false
			reason := sha256.Sum256([]byte("workflow-stop:" + strconv.FormatInt(root.ID, 10)))
			for nodeID, state := range states {
				if state.RunID > 0 && !model.IsAgentRunTerminal(children[state.RunID].Status) {
					result, err := model.RequestAgentRunCancellation(tx, agenttypes.AgentRunJournalScope{TeamID: root.TeamID, WorkspaceID: root.WorkspaceID, RunID: state.RunID}, hex.EncodeToString(reason[:]))
					if err != nil {
						return err
					}
					state.Status = result.Status
					pending = pending || !model.IsAgentRunTerminal(result.Status)
				} else if state.Status == "pending" || state.Status == "ready" || state.Status == "waiting_review" {
					state.Status = "skipped"
				}
				states[nodeID] = state
			}
			if !pending {
				root.Status = "cancelled"
				if root.ErrorCode != "" {
					root.Status = "failed"
				}
			}
		}
		return model.SaveAgentWorkflowRun(tx, root, states)
	})
	return planned, err
}
