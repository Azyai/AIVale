package model

import (
	"strconv"

	agenttypes "github.com/QuantumNous/new-api/types/agent"
	"gorm.io/gorm"
	"gorm.io/gorm/schema"
)

type AgentKnowledgeText string

func (AgentKnowledgeText) GormDataType() string { return "text" }
func (AgentKnowledgeText) GormDBDataType(db *gorm.DB, _ *schema.Field) string {
	if db.Dialector.Name() == "mysql" {
		return "mediumtext"
	}
	return "text"
}

// Knowledge tables belong only to the main database. All operations constrain
// workspace and team; document bodies never enter the analytics log database.
type AgentKnowledgeBase struct {
	ID             int64  `gorm:"primaryKey"`
	WorkspaceID    int64  `gorm:"not null;index:ix_ag_kb_scope,priority:1"`
	TeamID         int64  `gorm:"not null;index:ix_ag_kb_scope,priority:2"`
	CreatedBy      int64  `gorm:"not null"`
	CreationHash   string `gorm:"size:64;not null;uniqueIndex:ux_ag_kb_creation"`
	CreationIntent string `gorm:"size:64;not null"`
	Name           string `gorm:"size:256;not null"`
	Description    string `gorm:"type:text;not null"`
	Revision       int64  `gorm:"not null"`
	DocumentCount  int    `gorm:"not null"`
	ChunkCount     int    `gorm:"not null"`
	CharacterCount int    `gorm:"not null"`
	CreatedAt      int64  `gorm:"autoCreateTime:false;not null"`
	UpdatedAt      int64  `gorm:"autoUpdateTime:false;not null"`
}

func (AgentKnowledgeBase) TableName() string { return "ag_knowledge_bases" }

type AgentKnowledgeDocument struct {
	SourceDocumentID int64              `gorm:"not null"`
	SourceRunID      int64              `gorm:"not null"`
	ID               int64              `gorm:"primaryKey"`
	WorkspaceID      int64              `gorm:"not null;index:ix_ag_kdoc_scope,priority:1"`
	TeamID           int64              `gorm:"not null;index:ix_ag_kdoc_scope,priority:2"`
	KnowledgeBaseID  int64              `gorm:"not null;index:ix_ag_kdoc_scope,priority:3"`
	CreatedBy        int64              `gorm:"not null"`
	CreationHash     string             `gorm:"size:64;not null;uniqueIndex:ux_ag_kdoc_creation"`
	CreationIntent   string             `gorm:"size:64;not null"`
	Name             string             `gorm:"size:256;not null"`
	MediaType        string             `gorm:"size:128;not null"`
	ByteSize         int                `gorm:"not null"`
	Content          AgentKnowledgeText `gorm:"not null"`
	ContentHash      string             `gorm:"size:64;not null"`
	CharacterCount   int                `gorm:"not null"`
	ChunkCount       int                `gorm:"not null"`
	SplitMode        string             `gorm:"size:24;not null"`
	ChunkSize        int                `gorm:"not null"`
	ChunkOverlap     int                `gorm:"not null"`
	ChildChunkSize   int                `gorm:"not null"`
	Revision         int64              `gorm:"not null"`
	CreatedAt        int64              `gorm:"autoCreateTime:false;not null"`
	UpdatedAt        int64              `gorm:"autoUpdateTime:false;not null"`
}

func (AgentKnowledgeDocument) TableName() string { return "ag_knowledge_documents" }

type AgentKnowledgeChunk struct {
	ID              int64  `gorm:"primaryKey"`
	WorkspaceID     int64  `gorm:"not null;index:ix_ag_kchunk_scope,priority:1"`
	TeamID          int64  `gorm:"not null;index:ix_ag_kchunk_scope,priority:2"`
	KnowledgeBaseID int64  `gorm:"not null;index:ix_ag_kchunk_scope,priority:3"`
	DocumentID      int64  `gorm:"not null;uniqueIndex:ux_ag_kchunk_ordinal,priority:1"`
	Ordinal         int    `gorm:"not null;uniqueIndex:ux_ag_kchunk_ordinal,priority:2"`
	Heading         string `gorm:"size:512;not null"`
	Content         string `gorm:"type:text;not null"`
	ParentContent   string `gorm:"type:text;not null"`
	ContentHash     string `gorm:"size:64;not null"`
	CharacterCount  int    `gorm:"not null"`
}

func (AgentKnowledgeChunk) TableName() string { return "ag_knowledge_chunks" }

// Mutation facts contain identifiers and revisions only, never document text,
// filenames, queries or request bodies. They commit with the resource mutation.
type AgentKnowledgeAudit struct {
	ID              int64  `gorm:"primaryKey"`
	WorkspaceID     int64  `gorm:"not null;index:ix_ag_kaudit_scope,priority:1"`
	TeamID          int64  `gorm:"not null;index:ix_ag_kaudit_scope,priority:2"`
	ActorID         int64  `gorm:"not null"`
	KnowledgeBaseID int64  `gorm:"not null"`
	DocumentID      int64  `gorm:"not null"`
	Operation       string `gorm:"size:32;not null"`
	Revision        int64  `gorm:"not null"`
	CreatedAt       int64  `gorm:"autoCreateTime:false;not null"`
}

func (AgentKnowledgeAudit) TableName() string { return "ag_knowledge_audit" }

// ValidateAgentKnowledgeReferences accepts only a scope established by the caller's
// current management or Run authorization. It does not establish identity or
// permission. Call inside the caller's workspace transaction when used by a Run.
func ValidateAgentKnowledgeReferences(db *gorm.DB, scope AgentScope, ids []int64) error {
	if db == nil || scope.WorkspaceID <= 0 || scope.TeamID < 0 || len(ids) < 1 || len(ids) > 4 {
		return agenttypes.NewInvalidArgument("knowledge_base_ids", "Select between one and four knowledge bases")
	}
	seen := map[int64]bool{}
	for _, id := range ids {
		if id <= 0 || seen[id] {
			return agenttypes.NewInvalidArgument("knowledge_base_ids", "Knowledge base IDs must be unique positive integers")
		}
		seen[id] = true
	}
	var count int64
	if err := db.Model(&AgentKnowledgeBase{}).Where("workspace_id = ? AND team_id = ? AND id IN ?", scope.WorkspaceID, scope.TeamID, ids).Count(&count).Error; err != nil {
		return err
	}
	if count != int64(len(ids)) {
		return agenttypes.NewError(agenttypes.ResourceNotFound, nil)
	}
	return nil
}

func ListAgentKnowledgeCandidates(db *gorm.DB, scope AgentScope, ids []int64) ([]agenttypes.KnowledgeChunk, error) {
	if err := ValidateAgentKnowledgeReferences(db, scope, ids); err != nil {
		return nil, err
	}
	var rows []struct {
		AgentKnowledgeChunk
		DocumentName string
	}
	err := db.Table("ag_knowledge_chunks AS kc").Select("kc.*, kd.name AS document_name").
		Joins("JOIN ag_knowledge_documents kd ON kd.id = kc.document_id AND kd.workspace_id = kc.workspace_id AND kd.team_id = kc.team_id AND kd.knowledge_base_id = kc.knowledge_base_id").
		Where("kc.workspace_id = ? AND kc.team_id = ? AND kc.knowledge_base_id IN ?", scope.WorkspaceID, scope.TeamID, ids).
		Order("kc.id ASC").Limit(4001).Find(&rows).Error
	if err != nil {
		return nil, err
	}
	if len(rows) > 4000 {
		return nil, agenttypes.NewError(agenttypes.PayloadTooLarge, nil)
	}
	result := make([]agenttypes.KnowledgeChunk, 0, len(rows))
	for _, row := range rows {
		result = append(result, agenttypes.KnowledgeChunk{ID: strconv.FormatInt(row.ID, 10), DocumentID: strconv.FormatInt(row.DocumentID, 10), KnowledgeBaseID: strconv.FormatInt(row.KnowledgeBaseID, 10), DocumentName: row.DocumentName, Ordinal: row.Ordinal, Heading: row.Heading, Content: row.Content, ParentContent: row.ParentContent, ContentHash: row.ContentHash, CharacterCount: row.CharacterCount})
	}
	return result, nil
}
