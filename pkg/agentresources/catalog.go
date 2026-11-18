package agentresources

import (
	_ "embed"
	"github.com/QuantumNous/new-api/common"
	"slices"
)

//go:embed catalog.json
var catalogJSON []byte

type Resource struct {
	ID          string   `json:"id"`
	Kind        string   `json:"kind"`
	Name        string   `json:"name"`
	Version     string   `json:"version"`
	Instruction string   `json:"instruction"`
	Description string   `json:"description"`
	Publisher   string   `json:"publisher"`
	Source      string   `json:"source"`
	License     string   `json:"license"`
	Content     string   `json:"content"`
	Origin      string   `json:"origin"`
	Visibility  string   `json:"visibility"`
	OwnerID     string   `json:"owner_id,omitempty"`
	IsOwner     bool     `json:"is_owner"`
	Revision    int64    `json:"revision"`
	CreatedAt   int64    `json:"created_at"`
	UpdatedAt   int64    `json:"updated_at"`
	ToolSteps   []string `json:"tool_steps,omitempty"`
}

var catalog = func() map[string]Resource {
	var entries []Resource
	if err := common.Unmarshal(catalogJSON, &entries); err != nil {
		panic("invalid built-in resource catalog")
	}
	result := make(map[string]Resource, len(entries))
	for _, entry := range entries {
		entry.Origin, entry.Visibility = "official", "public"
		result[entry.ID] = entry
	}
	return result
}()

func Lookup(id string) (Resource, bool) { resource, ok := catalog[id]; return resource, ok }

// All returns a stable copy of the bundled catalog. User resources are stored separately.
func All() []Resource {
	result := make([]Resource, 0, len(catalog))
	for _, resource := range catalog {
		result = append(result, resource)
	}
	slices.SortFunc(result, func(a, b Resource) int {
		if a.ID < b.ID {
			return -1
		}
		if a.ID > b.ID {
			return 1
		}
		return 0
	})
	return result
}
