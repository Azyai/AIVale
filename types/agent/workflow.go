package agent

import (
	"math"
	"regexp"
	"strconv"
	"strings"
	"unicode/utf8"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/pkg/agentresources"
)

// WorkflowGraph is a bounded DAG. Agent versions are pinned at publication.
// A router selects named outgoing edges by returning {"routes":["label"]}.
type WorkflowGraph struct {
	SchemaVersion int            `json:"schema_version"`
	Nodes         []WorkflowNode `json:"nodes"`
	Edges         []WorkflowEdge `json:"edges"`
}
type WorkflowNode struct {
	KnowledgeBaseID string  `json:"knowledge_base_id,omitempty"`
	KnowledgeTopK   int     `json:"knowledge_top_k,omitempty"`
	InputTemplate   *string `json:"input_template,omitempty"`
	ToolID          string  `json:"tool_id,omitempty"`
	ToolInput       *string `json:"tool_input,omitempty"`
	// ToolSteps is server-generated at publication for a user tool. Draft
	// writes never accept it, so an arbitrary client cannot forge a pipeline.
	ToolSteps   []string `json:"tool_steps,omitempty"`
	Skills      []string `json:"skills,omitempty"`
	ID          string   `json:"id"`
	Kind        string   `json:"kind"`
	Name        string   `json:"name"`
	AgentID     string   `json:"agent_id,omitempty"`
	VersionID   string   `json:"version_id,omitempty"`
	Model       string   `json:"model,omitempty"`
	Task        string   `json:"task,omitempty"`
	BudgetQuota string   `json:"budget_quota,omitempty"`
	X           float64  `json:"x"`
	Y           float64  `json:"y"`
}
type WorkflowEdge struct {
	ID     string `json:"id"`
	Source string `json:"source"`
	Target string `json:"target"`
	Route  string `json:"route,omitempty"`
}

var workflowIdentifier = regexp.MustCompile(`^[a-zA-Z][a-zA-Z0-9_-]{0,47}$`)
var userResourceIdentifier = regexp.MustCompile(`^user-[1-9][0-9]{0,18}$`)

// Incomplete connections are valid in a draft; malformed node data is not.
func (graph WorkflowGraph) ValidateDraft() error {
	invalid := func() error { return NewInvalidArgument("graph", "Invalid workflow node or connection") }
	wire, err := common.Marshal(graph)
	if err != nil || len(wire) > 48*1024 || graph.SchemaVersion != 1 || len(graph.Nodes) < 2 || len(graph.Nodes) > 12 || len(graph.Edges) > 32 {
		return invalid()
	}
	ids := map[string]bool{}
	for _, node := range graph.Nodes {
		if node.KnowledgeBaseID != "" {
			id, err := strconv.ParseInt(node.KnowledgeBaseID, 10, 64)
			if node.Kind != "knowledge" || err != nil || id < 1 || id > MaxSafeInteger || strconv.FormatInt(id, 10) != node.KnowledgeBaseID {
				return invalid()
			}
		}
		if node.KnowledgeTopK < 0 || node.KnowledgeTopK > 8 || node.KnowledgeTopK != 0 && node.Kind != "knowledge" {
			return invalid()
		}
		if node.InputTemplate != nil && (node.Kind == "start" || node.ToolInput != nil || len(*node.InputTemplate) > agentresources.MaxText || !utf8.ValidString(*node.InputTemplate) || strings.ContainsRune(*node.InputTemplate, 0)) {
			return invalid()
		}
		if ids[node.ID] || !workflowIdentifier.MatchString(node.ID) || strings.TrimSpace(node.Name) == "" || len(node.Name) > 256 || len(node.Task) > 2048 || len(node.Model) > 256 || !utf8.ValidString(node.Name+node.Task+node.Model) || strings.ContainsRune(node.Name+node.Task+node.Model, 0) || math.IsNaN(node.X) || math.IsInf(node.X, 0) || math.IsNaN(node.Y) || math.IsInf(node.Y, 0) || math.Abs(node.X) > 100000 || math.Abs(node.Y) > 100000 {
			return invalid()
		}
		if node.ToolID != "" {
			resource, ok := agentresources.Lookup(node.ToolID)
			if (!ok || resource.Kind != "tool") && !userResourceIdentifier.MatchString(node.ToolID) || node.Kind != "tool" {
				return invalid()
			}
		}
		if len(node.ToolSteps) > 0 {
			if node.Kind != "tool" || !userResourceIdentifier.MatchString(node.ToolID) || len(node.ToolSteps) > 8 {
				return invalid()
			}
			for _, step := range node.ToolSteps {
				resource, ok := agentresources.Lookup(step)
				if !ok || resource.Kind != "tool" {
					return invalid()
				}
			}
		}
		if node.ToolInput != nil && (node.Kind != "tool" || len(*node.ToolInput) > agentresources.MaxText || !utf8.ValidString(*node.ToolInput)) {
			return invalid()
		}
		if len(node.Skills) > 4 || len(node.Skills) > 0 && node.Kind != "agent" && node.Kind != "router" {
			return invalid()
		}
		seenSkills := map[string]bool{}
		for _, id := range node.Skills {
			resource, ok := agentresources.Lookup(id)
			if (!ok || resource.Kind != "skill") && !userResourceIdentifier.MatchString(id) || seenSkills[id] {
				return invalid()
			}
			seenSkills[id] = true
		}
		ids[node.ID] = true
		switch node.Kind {
		case "start", "output", "join", "agent", "router", "tool", "review", "knowledge":
		default:
			return invalid()
		}
		for _, id := range []string{node.AgentID, node.VersionID, node.BudgetQuota} {
			if id != "" {
				number, err := strconv.ParseInt(id, 10, 64)
				if err != nil || number < 1 || strconv.FormatInt(number, 10) != id {
					return invalid()
				}
			}
		}
	}
	edges := map[string]bool{}
	for _, edge := range graph.Edges {
		if !ids[edge.Source] || !ids[edge.Target] || !workflowIdentifier.MatchString(edge.ID) || edges[edge.ID] || edge.Route != "" && !workflowIdentifier.MatchString(edge.Route) {
			return invalid()
		}
		edges[edge.ID] = true
	}
	return nil
}

// Validate also returns topological order and the maximum aggregate cost.
// No loops, hidden nodes, disconnected nodes or unbounded fan-out are accepted.
func (graph WorkflowGraph) Validate() ([]WorkflowNode, int64, error) {
	if err := graph.ValidateDraft(); err != nil {
		return nil, 0, err
	}
	invalid := func() ([]WorkflowNode, int64, error) {
		return nil, 0, NewInvalidArgument("graph", "Use a connected acyclic workflow with one start, one output and up to 12 nodes")
	}
	encoded, err := common.Marshal(graph)
	if err != nil || len(encoded) > 48*1024 || graph.SchemaVersion != 1 || len(graph.Nodes) < 3 || len(graph.Nodes) > 12 || len(graph.Edges) > 32 {
		return invalid()
	}
	nodes := make(map[string]WorkflowNode, len(graph.Nodes))
	incoming := map[string]int{}
	outgoing := map[string]int{}
	start, output := "", ""
	var budget int64
	for _, node := range graph.Nodes {
		if !workflowIdentifier.MatchString(node.ID) || strings.TrimSpace(node.Name) == "" || !utf8.ValidString(node.Name+node.Task) || len(node.Name) > 256 || len(node.Task) > 2048 || strings.ContainsRune(node.Name+node.Task, 0) || math.IsNaN(node.X) || math.IsInf(node.X, 0) || math.IsNaN(node.Y) || math.IsInf(node.Y, 0) || math.Abs(node.X) > 100000 || math.Abs(node.Y) > 100000 {
			return invalid()
		}
		if _, exists := nodes[node.ID]; exists {
			return invalid()
		}
		nodes[node.ID] = node
		switch node.Kind {
		case "start":
			if start != "" {
				return invalid()
			}
			start = node.ID
		case "output":
			if output != "" {
				return invalid()
			}
			output = node.ID
		case "join", "review":
		case "knowledge":
			if node.KnowledgeBaseID == "" {
				return invalid()
			}
		case "tool":
			resource, ok := agentresources.Lookup(node.ToolID)
			if (!ok || resource.Kind != "tool") && !userResourceIdentifier.MatchString(node.ToolID) {
				return invalid()
			}
		case "agent", "router":
			for _, id := range []string{node.AgentID, node.VersionID} {
				n, e := strconv.ParseInt(id, 10, 64)
				if e != nil || n < 1 || strconv.FormatInt(n, 10) != id {
					return invalid()
				}
			}
			quota, e := strconv.ParseInt(node.BudgetQuota, 10, 64)
			if e != nil || quota < 1 || quota > common.MaxQuota || strconv.FormatInt(quota, 10) != node.BudgetQuota || budget > common.MaxQuota-quota {
				return invalid()
			}
			budget += quota
		default:
			return invalid()
		}
		if node.Kind != "agent" && node.Kind != "router" && (node.AgentID != "" || node.VersionID != "" || node.Model != "" || node.Task != "" || node.BudgetQuota != "") {
			return invalid()
		}
	}
	if start == "" || output == "" {
		return invalid()
	}
	edgeIDs := map[string]bool{}
	pairs := map[string]bool{}
	routes := map[string]bool{}
	for _, edge := range graph.Edges {
		source, sok := nodes[edge.Source]
		_, tok := nodes[edge.Target]
		pair := edge.Source + ":" + edge.Target
		if !sok || !tok || edge.Source == edge.Target || !workflowIdentifier.MatchString(edge.ID) || edgeIDs[edge.ID] || pairs[pair] {
			return invalid()
		}
		edgeIDs[edge.ID] = true
		pairs[pair] = true
		if source.Kind == "router" {
			key := source.ID + ":" + edge.Route
			if !workflowIdentifier.MatchString(edge.Route) || routes[key] {
				return invalid()
			}
			routes[key] = true
		} else if edge.Route != "" {
			return invalid()
		}
		incoming[edge.Target]++
		outgoing[edge.Source]++
	}
	for _, node := range graph.Nodes {
		if node.ID == start {
			if incoming[node.ID] != 0 {
				return invalid()
			}
		} else if incoming[node.ID] == 0 {
			return invalid()
		}
		if node.ID == output {
			if outgoing[node.ID] != 0 {
				return invalid()
			}
		} else if outgoing[node.ID] == 0 {
			return invalid()
		}
	}
	queue := []string{start}
	ordered := make([]WorkflowNode, 0, len(nodes))
	for len(queue) > 0 {
		id := queue[0]
		queue = queue[1:]
		ordered = append(ordered, nodes[id])
		for _, edge := range graph.Edges {
			if edge.Source == id {
				incoming[edge.Target]--
				if incoming[edge.Target] == 0 {
					queue = append(queue, edge.Target)
				}
			}
		}
	}
	if len(ordered) != len(nodes) {
		return invalid()
	}
	if err := graph.validateInputReferences(ordered); err != nil {
		return nil, 0, err
	}
	return ordered, budget, nil
}

type WorkflowNodeState struct {
	ReviewHash string   `json:"review_hash,omitempty"`
	Decision   string   `json:"decision,omitempty"`
	ReviewedAt int64    `json:"reviewed_at,omitempty"`
	Output     string   `json:"output,omitempty"`
	ErrorCode  string   `json:"error_code,omitempty"`
	Status     string   `json:"status"`
	RunID      int64    `json:"run_id,omitempty"`
	Routes     []string `json:"routes,omitempty"`
}
