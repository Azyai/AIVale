package application

import (
	"regexp"
	"strings"
	"unicode/utf8"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/pkg/agentresources"
	agenttypes "github.com/QuantumNous/new-api/types/agent"
)

var instructionSkillID = regexp.MustCompile(`^(skill-[a-z0-9][a-z0-9-]{0,57}|user-[1-9][0-9]{0,18})$`)

// Full snapshots are decoded without consulting the live catalog so historical
// runs stay reproducible. ValidateDraft separately checks current catalog facts.
func parseInstructionSkills(raw []byte) ([]agenttypes.AgentInstructionSkill, error) {
	if len(raw) == 0 {
		return nil, nil
	}
	invalid := agenttypes.NewInvalidArgument("instruction_skills", "Choose up to four unique available instruction Skills")
	var entries []common.RawMessage
	// Workflow variants can combine four inherited and four node Skills.
	// Editable drafts retain their separate four-Skill limit in ValidateDraft.
	if common.Unmarshal(raw, &entries) != nil || entries == nil || len(entries) > 8 {
		return nil, invalid
	}
	var result []agenttypes.AgentInstructionSkill
	seen := map[string]bool{}
	for _, entry := range entries {
		fields, err := agentConfigObject(entry, "instruction_skills", "id", "version", "name", "instruction")
		if err != nil {
			return nil, invalid
		}
		var skill agenttypes.AgentInstructionSkill
		if common.Unmarshal(entry, &skill) != nil || !instructionSkillID.MatchString(skill.ID) || seen[skill.ID] {
			return nil, invalid
		}
		if len(fields) == 1 {
			resource, found := agentresources.Lookup(skill.ID)
			if !found || resource.Kind != "skill" {
				return nil, invalid
			}
			skill = agenttypes.AgentInstructionSkill{ID: resource.ID, Name: resource.Name, Version: resource.Version, Instruction: resource.Instruction}
		} else if len(fields) != 4 {
			return nil, invalid
		}
		for _, value := range []struct {
			text string
			max  int
		}{{skill.Version, 64}, {skill.Name, 256}, {skill.Instruction, 32 * 1024}} {
			if !utf8.ValidString(value.text) || strings.TrimSpace(value.text) == "" || strings.ContainsRune(value.text, 0) || len(value.text) > value.max {
				return nil, invalid
			}
		}
		seen[skill.ID] = true
		result = append(result, skill)
	}
	return result, nil
}
