package agentknowledge

import (
	"context"
	"errors"

	"github.com/QuantumNous/new-api/model"
	"gorm.io/gorm"
	"gorm.io/gorm/logger"
)

// BackfillKnowledgeIndex queues bounded batches from the current SQL revision.
// Existing job rows, including completed ones, are the durable progress record.
func BackfillKnowledgeIndex(ctx context.Context, db *gorm.DB, limit int) (int, error) {
	return backfillIndexProfile(ctx, db, "", limit)
}

func backfillIndexProfile(ctx context.Context, db *gorm.DB, profile string, limit int) (int, error) {
	if db == nil || limit < 1 || limit > 128 {
		return 0, errors.New("invalid knowledge index backfill request")
	}
	db = db.Session(&gorm.Session{Context: ctx, Logger: logger.Discard})
	var rows []struct {
		ID, WorkspaceID, TeamID, KnowledgeBaseID, Revision int64
	}
	err := db.Transaction(func(tx *gorm.DB) error {
		err := tx.Table("ag_knowledge_documents AS d").
			Select("d.id, d.workspace_id, d.team_id, d.knowledge_base_id, d.revision").
			Joins("JOIN ag_knowledge_bases AS b ON b.id = d.knowledge_base_id AND b.workspace_id = d.workspace_id AND b.team_id = d.team_id").
			Where(`NOT EXISTS (
				SELECT 1 FROM ag_knowledge_index_jobs j
				WHERE j.workspace_id = d.workspace_id AND j.team_id = d.team_id
					AND j.knowledge_base_id = d.knowledge_base_id AND j.document_id = d.id
					AND j.revision = d.revision AND j.operation = ? AND j.profile_id = ?
			)`, model.KnowledgeIndexUpsert, profile).Order("d.id").Limit(limit).Find(&rows).Error
		if err != nil {
			return err
		}
		for _, row := range rows {
			if err := model.EnqueueKnowledgeIndexForProfile(tx, profile, row.WorkspaceID, row.TeamID, row.KnowledgeBaseID, row.ID, row.Revision, model.KnowledgeIndexUpsert, nil); err != nil {
				return err
			}
		}
		return nil
	})
	if err != nil {
		return 0, err
	}
	return len(rows), nil
}
