package agent

import (
	"regexp"
	"strings"

	"github.com/QuantumNous/new-api/pkg/agentresources"
)

type workflowInputPart struct {
	text, node      string
	input, optional bool
}

var workflowInputReference = regexp.MustCompile(`^nodes\.([a-zA-Z][a-zA-Z0-9_-]{0,47})\.output(\?)?$`)

// Templates substitute text only. They cannot evaluate code, read credentials,
// load files, or recursively interpret the contents of a referenced output.
func parseWorkflowInput(template string) ([]workflowInputPart, error) {
	parts := []workflowInputPart{}
	references := 0
	for {
		literal, rest, found := strings.Cut(template, "{{")
		parts = append(parts, workflowInputPart{text: literal})
		if !found {
			return parts, nil
		}
		selector, remaining, closed := strings.Cut(rest, "}}")
		references++
		if !closed || references > 64 {
			return nil, NewInvalidArgument("graph", "Invalid workflow input template")
		}
		selector = strings.TrimSpace(selector)
		if selector == "input" {
			parts = append(parts, workflowInputPart{input: true})
		} else {
			match := workflowInputReference.FindStringSubmatch(selector)
			if match == nil {
				return nil, NewInvalidArgument("graph", "Invalid workflow input template")
			}
			parts = append(parts, workflowInputPart{node: match[1], optional: match[2] == "?"})
		}
		template = remaining
	}
}

func (graph WorkflowGraph) validateInputReferences(ordered []WorkflowNode) error {
	ancestors := map[string]map[string]bool{}
	for _, node := range ordered {
		upstream := map[string]bool{}
		for _, edge := range graph.Edges {
			if edge.Target != node.ID {
				continue
			}
			upstream[edge.Source] = true
			for id := range ancestors[edge.Source] {
				upstream[id] = true
			}
		}
		ancestors[node.ID] = upstream
		if node.InputTemplate == nil {
			continue
		}
		parts, err := parseWorkflowInput(*node.InputTemplate)
		if err != nil {
			return err
		}
		for _, part := range parts {
			if part.node != "" && !upstream[part.node] {
				return NewInvalidArgument("graph", "Input variables must reference an upstream node")
			}
		}
	}
	return nil
}

// ResolveInput receives only the current execution's outputs. Optional references
// become empty only when their source was explicitly skipped, never while pending.
func (node WorkflowNode) ResolveInput(input string, upstream []string, outputs map[string]string, states map[string]WorkflowNodeState) (string, error) {
	if node.InputTemplate == nil {
		if node.ToolInput != nil {
			return *node.ToolInput, nil
		}
		return strings.Join(upstream, "\n\n"), nil
	}
	parts, err := parseWorkflowInput(*node.InputTemplate)
	if err != nil {
		return "", err
	}
	var result strings.Builder
	for _, part := range parts {
		value := part.text
		if part.input {
			value = input
		}
		if part.node != "" {
			state, found := states[part.node]
			if part.optional && found && state.Status == "skipped" {
				value = ""
			} else {
				var available bool
				value, available = outputs[part.node]
				if !found || state.Status != "succeeded" || !available {
					return "", NewError(InvalidState, nil)
				}
			}
		}
		if len(value) > agentresources.MaxText-result.Len() {
			return "", NewError(PayloadTooLarge, nil)
		}
		result.WriteString(value)
	}
	return result.String(), nil
}
