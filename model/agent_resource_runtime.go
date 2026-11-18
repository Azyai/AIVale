package model

import (
	"strings"

	agenttypes "github.com/QuantumNous/new-api/types/agent"
	"gorm.io/gorm"
)

// AuthorizeAgentInstructionSkills rechecks live access to frozen user content.
// It deliberately does not compare revisions: published versions keep the exact
// reviewed instructions, while deletion or a visibility change revokes reuse.
func AuthorizeAgentInstructionSkills(db *gorm.DB, userID, workspaceID, teamID int64, skills []agenttypes.AgentInstructionSkill) error {
	for _, skill := range skills {
		if strings.HasPrefix(skill.ID, "user-") {
			if err := AuthorizeAgentResource(db, userID, workspaceID, teamID, skill.ID, "skill"); err != nil {
				return err
			}
		}
	}
	return nil
}
