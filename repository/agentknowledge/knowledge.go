package agentknowledge

import (
	"context"
	"errors"
	"strconv"
	"time"
	"unicode/utf8"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/service/agent"
	"github.com/QuantumNous/new-api/service/agentknowledge/application"
	agenttypes "github.com/QuantumNous/new-api/types/agent"
	"gorm.io/gorm"
	"gorm.io/gorm/logger"
)

type Repository struct {
	db       *gorm.DB
	identity model.AuthSessionIdentity
}

func New(db *gorm.DB, identity model.AuthSessionIdentity) *Repository {
	return &Repository{db: db, identity: identity}
}

func (r *Repository) withWorkspace(ctx context.Context, workspaceID int64, content bool, apply func(*gorm.DB, *model.AgentWorkspaceWriteFacts) error) error {
	if r == nil || r.db == nil || ctx == nil || workspaceID <= 0 {
		return agenttypes.NewError(agenttypes.InternalError, nil)
	}
	db := r.db.Session(&gorm.Session{Context: ctx, Logger: logger.Discard})
	err := model.WithAgentWorkspaceWriteFacts(db, r.identity, workspaceID, func(tx *gorm.DB, facts *model.AgentWorkspaceWriteFacts) error {
		var err error
		if content {
			err = agent.AuthorizeLockedAgentDraft(facts)
		} else {
			err = agent.AuthorizeLockedKnowledgeRead(facts)
		}
		if err != nil {
			return err
		}
		return apply(tx, facts)
	})
	return model.AgentWorkflowError(err)
}

func baseView(row model.AgentKnowledgeBase) agenttypes.KnowledgeBase {
	return agenttypes.KnowledgeBase{ID: strconv.FormatInt(row.ID, 10), Name: row.Name, Description: row.Description, Revision: row.Revision, DocumentCount: row.DocumentCount, ChunkCount: row.ChunkCount, CharacterCount: row.CharacterCount, RetrievalMode: "lexical", CreatedAt: row.CreatedAt, UpdatedAt: row.UpdatedAt}
}
func documentView(row model.AgentKnowledgeDocument) agenttypes.KnowledgeDocument {
	view := agenttypes.KnowledgeDocument{ID: strconv.FormatInt(row.ID, 10), KnowledgeBaseID: strconv.FormatInt(row.KnowledgeBaseID, 10), Name: row.Name, MediaType: row.MediaType, ByteSize: row.ByteSize, CharacterCount: row.CharacterCount, ChunkCount: row.ChunkCount, ContentHash: row.ContentHash, Status: "ready", Revision: row.Revision,
		KnowledgeSplitOptions: agenttypes.KnowledgeSplitOptions{SplitMode: row.SplitMode, ChunkSize: row.ChunkSize, ChunkOverlap: row.ChunkOverlap, ChildChunkSize: row.ChildChunkSize}, CreatedAt: row.CreatedAt, UpdatedAt: row.UpdatedAt}
	if row.SourceDocumentID > 0 {
		view.SourceDocumentID = strconv.FormatInt(row.SourceDocumentID, 10)
	}
	if row.SourceRunID > 0 {
		view.SourceRunID = strconv.FormatInt(row.SourceRunID, 10)
	}
	return view
}

func scoped(tx *gorm.DB, facts *model.AgentWorkspaceWriteFacts) *gorm.DB {
	return tx.Where("workspace_id = ? AND team_id = ?", facts.Workspace.ID, facts.TeamID)
}
func loadBase(tx *gorm.DB, facts *model.AgentWorkspaceWriteFacts, id int64) (model.AgentKnowledgeBase, error) {
	var row model.AgentKnowledgeBase
	err := scoped(tx, facts).Where("id = ?", id).Take(&row).Error
	return row, err
}
func loadDocument(tx *gorm.DB, facts *model.AgentWorkspaceWriteFacts, baseID, id int64) (model.AgentKnowledgeDocument, error) {
	var row model.AgentKnowledgeDocument
	err := scoped(tx, facts).Where("knowledge_base_id = ? AND id = ?", baseID, id).Take(&row).Error
	return row, err
}
func detail(tx *gorm.DB, facts *model.AgentWorkspaceWriteFacts, doc model.AgentKnowledgeDocument) (agenttypes.KnowledgeDocumentDetail, error) {
	var rows []model.AgentKnowledgeChunk
	err := scoped(tx, facts).Where("knowledge_base_id = ? AND document_id = ?", doc.KnowledgeBaseID, doc.ID).Order("ordinal ASC").Limit(application.MaxDocumentChunks + 1).Find(&rows).Error
	if err != nil {
		return agenttypes.KnowledgeDocumentDetail{}, err
	}
	if len(rows) > application.MaxDocumentChunks || len(rows) != doc.ChunkCount {
		return agenttypes.KnowledgeDocumentDetail{}, agenttypes.NewError(agenttypes.InternalError, nil)
	}
	result := agenttypes.KnowledgeDocumentDetail{Document: documentView(doc), Chunks: []agenttypes.KnowledgeChunk{}}
	for _, row := range rows {
		result.Chunks = append(result.Chunks, agenttypes.KnowledgeChunk{ID: strconv.FormatInt(row.ID, 10), DocumentID: strconv.FormatInt(doc.ID, 10), KnowledgeBaseID: strconv.FormatInt(doc.KnowledgeBaseID, 10), DocumentName: doc.Name, Ordinal: row.Ordinal, Heading: row.Heading, Content: row.Content, ParentContent: row.ParentContent, ContentHash: row.ContentHash, CharacterCount: row.CharacterCount})
	}
	return result, nil
}

func audit(tx *gorm.DB, facts *model.AgentWorkspaceWriteFacts, baseID, documentID int64, operation string, revision int64) error {
	return tx.Create(&model.AgentKnowledgeAudit{WorkspaceID: facts.Workspace.ID, TeamID: facts.TeamID, ActorID: facts.UserID, KnowledgeBaseID: baseID, DocumentID: documentID, Operation: operation, Revision: revision, CreatedAt: time.Now().UnixMilli()}).Error
}

func (r *Repository) List(ctx context.Context, workspaceID int64) (items []agenttypes.KnowledgeBase, err error) {
	items = []agenttypes.KnowledgeBase{}
	err = r.withWorkspace(ctx, workspaceID, false, func(tx *gorm.DB, facts *model.AgentWorkspaceWriteFacts) error {
		var rows []model.AgentKnowledgeBase
		if err := scoped(tx, facts).Order("id DESC").Limit(application.MaxWorkspaceBases + 1).Find(&rows).Error; err != nil {
			return err
		}
		items = make([]agenttypes.KnowledgeBase, 0, len(rows))
		for _, row := range rows {
			items = append(items, baseView(row))
		}
		return nil
	})
	return
}
func (r *Repository) Get(ctx context.Context, workspaceID, id int64) (result agenttypes.KnowledgeBase, err error) {
	err = r.withWorkspace(ctx, workspaceID, false, func(tx *gorm.DB, facts *model.AgentWorkspaceWriteFacts) error {
		row, e := loadBase(tx, facts, id)
		result = baseView(row)
		return e
	})
	return
}
func (r *Repository) Save(ctx context.Context, workspaceID, id int64, name, description string, revision int64, key string) (result agenttypes.KnowledgeBase, err error) {
	err = r.withWorkspace(ctx, workspaceID, true, func(tx *gorm.DB, facts *model.AgentWorkspaceWriteFacts) error {
		now := time.Now().UnixMilli()
		if id == 0 {
			if len(key) < 16 || len(key) > 128 {
				return agenttypes.NewInvalidArgument("idempotency_key", "An idempotency key is required")
			}
			wire, _ := common.Marshal([]string{name, description})
			hash := application.Digest(strconv.FormatInt(workspaceID, 10) + ":" + strconv.FormatInt(facts.UserID, 10) + ":" + key)
			var existing model.AgentKnowledgeBase
			e := scoped(tx, facts).Where("creation_hash = ?", hash).Take(&existing).Error
			if e == nil {
				if existing.CreationIntent != application.Digest(string(wire)) {
					return agenttypes.NewError(agenttypes.IdempotencyConflict, nil)
				}
				result = baseView(existing)
				return nil
			}
			if !errors.Is(e, gorm.ErrRecordNotFound) {
				return e
			}
			var count int64
			if e := scoped(tx, facts).Model(&model.AgentKnowledgeBase{}).Count(&count).Error; e != nil {
				return e
			}
			if count >= application.MaxWorkspaceBases {
				return agenttypes.NewInvalidArgument("knowledge_base", "A workspace can contain at most 20 knowledge bases")
			}
			row := model.AgentKnowledgeBase{WorkspaceID: workspaceID, TeamID: facts.TeamID, CreatedBy: facts.UserID, CreationHash: hash, CreationIntent: application.Digest(string(wire)), Name: name, Description: description, Revision: 1, CreatedAt: now, UpdatedAt: now}
			if e := tx.Create(&row).Error; e != nil {
				return e
			}
			result = baseView(row)
			return audit(tx, facts, row.ID, 0, "create", row.Revision)
		}
		row, e := loadBase(tx, facts, id)
		if e != nil {
			return e
		}
		if row.Revision != revision || row.Revision >= agenttypes.MaxSafeInteger {
			return agenttypes.NewError(agenttypes.DraftRevisionConflict, nil)
		}
		row.Name, row.Description, row.Revision, row.UpdatedAt = name, description, revision+1, now
		if e := scoped(tx, facts).Model(&model.AgentKnowledgeBase{}).Where("id = ?", id).Updates(map[string]any{"name": name, "description": description, "revision": row.Revision, "updated_at": now}).Error; e != nil {
			return e
		}
		result = baseView(row)
		return audit(tx, facts, id, 0, "update", row.Revision)
	})
	return
}
func (r *Repository) Delete(ctx context.Context, workspaceID, id, revision int64) error {
	return r.withWorkspace(ctx, workspaceID, true, func(tx *gorm.DB, facts *model.AgentWorkspaceWriteFacts) error {
		row, e := loadBase(tx, facts, id)
		if e != nil {
			return e
		}
		if row.Revision != revision {
			return agenttypes.NewError(agenttypes.DraftRevisionConflict, nil)
		}
		if e := scoped(tx, facts).Where("knowledge_base_id = ?", id).Delete(&model.AgentKnowledgeChunk{}).Error; e != nil {
			return e
		}
		if e := scoped(tx, facts).Where("knowledge_base_id = ?", id).Delete(&model.AgentKnowledgeDocument{}).Error; e != nil {
			return e
		}
		if e := scoped(tx, facts).Where("id = ?", id).Delete(&model.AgentKnowledgeBase{}).Error; e != nil {
			return e
		}
		if e := model.EnqueueKnowledgeIndex(tx, workspaceID, facts.TeamID, id, 0, row.Revision, model.KnowledgeIndexDeleteBase, nil); e != nil {
			return e
		}
		return audit(tx, facts, id, 0, "delete", revision)
	})
}
func (r *Repository) Documents(ctx context.Context, workspaceID, id int64) (items []agenttypes.KnowledgeDocument, err error) {
	items = []agenttypes.KnowledgeDocument{}
	err = r.withWorkspace(ctx, workspaceID, false, func(tx *gorm.DB, facts *model.AgentWorkspaceWriteFacts) error {
		if _, e := loadBase(tx, facts, id); e != nil {
			return e
		}
		var rows []model.AgentKnowledgeDocument
		if e := scoped(tx, facts).Omit("content").Where("knowledge_base_id = ?", id).Order("id DESC").Limit(application.MaxBaseDocuments + 1).Find(&rows).Error; e != nil {
			return e
		}
		items = make([]agenttypes.KnowledgeDocument, 0, len(rows))
		for _, row := range rows {
			items = append(items, documentView(row))
		}
		return nil
	})
	return
}
func (r *Repository) Document(ctx context.Context, workspaceID, id, documentID int64) (result agenttypes.KnowledgeDocumentDetail, err error) {
	err = r.withWorkspace(ctx, workspaceID, true, func(tx *gorm.DB, facts *model.AgentWorkspaceWriteFacts) error {
		if _, e := loadBase(tx, facts, id); e != nil {
			return e
		}
		doc, e := loadDocument(tx, facts, id, documentID)
		if e != nil {
			return e
		}
		result, e = detail(tx, facts, doc)
		return e
	})
	return
}
func (r *Repository) AuthorizeContent(ctx context.Context, workspaceID, id int64) error {
	return r.withWorkspace(ctx, workspaceID, true, func(tx *gorm.DB, facts *model.AgentWorkspaceWriteFacts) error {
		_, e := loadBase(tx, facts, id)
		return e
	})
}

func saveChunks(tx *gorm.DB, facts *model.AgentWorkspaceWriteFacts, doc model.AgentKnowledgeDocument, chunks []agenttypes.KnowledgeChunk) error {
	rows := make([]model.AgentKnowledgeChunk, 0, len(chunks))
	for _, c := range chunks {
		rows = append(rows, model.AgentKnowledgeChunk{WorkspaceID: facts.Workspace.ID, TeamID: facts.TeamID, KnowledgeBaseID: doc.KnowledgeBaseID, DocumentID: doc.ID, Ordinal: c.Ordinal, Heading: c.Heading, Content: c.Content, ParentContent: c.ParentContent, ContentHash: c.ContentHash, CharacterCount: c.CharacterCount})
	}
	return tx.CreateInBatches(&rows, 50).Error
}
func updateCounts(tx *gorm.DB, facts *model.AgentWorkspaceWriteFacts, base model.AgentKnowledgeBase, documents, chunks, characters int) error {
	if base.Revision >= agenttypes.MaxSafeInteger {
		return agenttypes.NewError(agenttypes.InvalidState, nil)
	}
	if base.DocumentCount+documents < 0 || base.DocumentCount+documents > application.MaxBaseDocuments || base.ChunkCount+chunks < 0 || base.ChunkCount+chunks > application.MaxBaseChunks || base.CharacterCount+characters < 0 {
		return agenttypes.NewInvalidArgument("document", "A knowledge base supports at most 50 documents and 1000 chunks")
	}
	return scoped(tx, facts).Model(&model.AgentKnowledgeBase{}).Where("id = ?", base.ID).Updates(map[string]any{"document_count": base.DocumentCount + documents, "chunk_count": base.ChunkCount + chunks, "character_count": base.CharacterCount + characters, "revision": base.Revision + 1, "updated_at": time.Now().UnixMilli()}).Error
}

func (r *Repository) Upload(ctx context.Context, workspaceID, id int64, prepared application.PreparedDocument, key string) (result agenttypes.KnowledgeDocumentDetail, err error) {
	err = r.withWorkspace(ctx, workspaceID, true, func(tx *gorm.DB, facts *model.AgentWorkspaceWriteFacts) error {
		base, e := loadBase(tx, facts, id)
		if e != nil {
			return e
		}
		if len(key) < 16 || len(key) > 128 {
			return agenttypes.NewInvalidArgument("idempotency_key", "An idempotency key is required")
		}
		if len(prepared.Content) > application.MaxTextBytes || len(prepared.Chunks) < 1 || len(prepared.Chunks) > application.MaxDocumentChunks {
			return agenttypes.NewError(agenttypes.PayloadTooLarge, nil)
		}
		if e := validateDerivedDocument(tx, facts, id, prepared); e != nil {
			return e
		}
		wire, _ := common.Marshal([]any{prepared.Name, prepared.ContentHash, prepared.Options, prepared.SourceDocumentID, prepared.SourceRunID, prepared.SourceRevision})
		hash := application.Digest(strconv.FormatInt(workspaceID, 10) + ":" + strconv.FormatInt(id, 10) + ":" + strconv.FormatInt(facts.UserID, 10) + ":" + key)
		var existing model.AgentKnowledgeDocument
		e = scoped(tx, facts).Where("knowledge_base_id = ? AND creation_hash = ?", id, hash).Take(&existing).Error
		if e == nil {
			if existing.CreationIntent != application.Digest(string(wire)) {
				return agenttypes.NewError(agenttypes.IdempotencyConflict, nil)
			}
			result, e = detail(tx, facts, existing)
			return e
		}
		if !errors.Is(e, gorm.ErrRecordNotFound) {
			return e
		}
		now := time.Now().UnixMilli()
		o := prepared.Options
		doc := model.AgentKnowledgeDocument{WorkspaceID: workspaceID, TeamID: facts.TeamID, KnowledgeBaseID: id, CreatedBy: facts.UserID, CreationHash: hash, CreationIntent: application.Digest(string(wire)), Name: prepared.Name, MediaType: prepared.MediaType, ByteSize: prepared.ByteSize, Content: model.AgentKnowledgeText(prepared.Content), ContentHash: prepared.ContentHash, CharacterCount: utf8.RuneCountInString(prepared.Content), ChunkCount: len(prepared.Chunks), SplitMode: o.SplitMode, ChunkSize: o.ChunkSize, ChunkOverlap: o.ChunkOverlap, ChildChunkSize: o.ChildChunkSize, Revision: 1, CreatedAt: now, UpdatedAt: now}
		doc.SourceDocumentID, doc.SourceRunID = prepared.SourceDocumentID, prepared.SourceRunID
		if e := updateCounts(tx, facts, base, 1, doc.ChunkCount, doc.CharacterCount); e != nil {
			return e
		}
		if e := tx.Create(&doc).Error; e != nil {
			return e
		}
		if e := saveChunks(tx, facts, doc, prepared.Chunks); e != nil {
			return e
		}
		if e := model.EnqueueKnowledgeIndex(tx, workspaceID, facts.TeamID, id, doc.ID, doc.Revision, model.KnowledgeIndexUpsert, nil); e != nil {
			return e
		}
		if e := audit(tx, facts, id, doc.ID, "upload", doc.Revision); e != nil {
			return e
		}
		result, e = detail(tx, facts, doc)
		return e
	})
	return
}
func (r *Repository) Reprocess(ctx context.Context, workspaceID, id, documentID, revision int64, o agenttypes.KnowledgeSplitOptions) (result agenttypes.KnowledgeDocumentDetail, err error) {
	err = r.withWorkspace(ctx, workspaceID, true, func(tx *gorm.DB, facts *model.AgentWorkspaceWriteFacts) error {
		base, e := loadBase(tx, facts, id)
		if e != nil {
			return e
		}
		doc, e := loadDocument(tx, facts, id, documentID)
		if e != nil {
			return e
		}
		if doc.Revision != revision || revision >= agenttypes.MaxSafeInteger {
			return agenttypes.NewError(agenttypes.DraftRevisionConflict, nil)
		}
		chunks, e := application.Split(string(doc.Content), o)
		if e != nil {
			return e
		}
		if e := updateCounts(tx, facts, base, 0, len(chunks)-doc.ChunkCount, 0); e != nil {
			return e
		}
		var oldChunks []int64
		if e := scoped(tx, facts).Model(&model.AgentKnowledgeChunk{}).Where("knowledge_base_id = ? AND document_id = ?", id, documentID).Order("id").Pluck("id", &oldChunks).Error; e != nil {
			return e
		}
		if e := scoped(tx, facts).Where("knowledge_base_id = ? AND document_id = ?", id, documentID).Delete(&model.AgentKnowledgeChunk{}).Error; e != nil {
			return e
		}
		doc.SplitMode, doc.ChunkSize, doc.ChunkOverlap, doc.ChildChunkSize, doc.ChunkCount, doc.Revision, doc.UpdatedAt = o.SplitMode, o.ChunkSize, o.ChunkOverlap, o.ChildChunkSize, len(chunks), revision+1, time.Now().UnixMilli()
		if e := scoped(tx, facts).Model(&model.AgentKnowledgeDocument{}).Where("id = ? AND knowledge_base_id = ?", documentID, id).Updates(map[string]any{"split_mode": o.SplitMode, "chunk_size": o.ChunkSize, "chunk_overlap": o.ChunkOverlap, "child_chunk_size": o.ChildChunkSize, "chunk_count": len(chunks), "revision": doc.Revision, "updated_at": doc.UpdatedAt}).Error; e != nil {
			return e
		}
		if e := saveChunks(tx, facts, doc, chunks); e != nil {
			return e
		}
		if len(oldChunks) > 0 {
			if e := model.EnqueueKnowledgeIndex(tx, workspaceID, facts.TeamID, id, documentID, doc.Revision, model.KnowledgeIndexDeleteChunks, oldChunks); e != nil {
				return e
			}
		}
		if e := model.EnqueueKnowledgeIndex(tx, workspaceID, facts.TeamID, id, documentID, doc.Revision, model.KnowledgeIndexUpsert, nil); e != nil {
			return e
		}
		if e := audit(tx, facts, id, documentID, "reprocess", doc.Revision); e != nil {
			return e
		}
		result, e = detail(tx, facts, doc)
		return e
	})
	return
}
func (r *Repository) DeleteDocument(ctx context.Context, workspaceID, id, documentID int64) error {
	return r.withWorkspace(ctx, workspaceID, true, func(tx *gorm.DB, facts *model.AgentWorkspaceWriteFacts) error {
		base, e := loadBase(tx, facts, id)
		if e != nil {
			return e
		}
		doc, e := loadDocument(tx, facts, id, documentID)
		if e != nil {
			return e
		}
		if e := scoped(tx, facts).Where("knowledge_base_id = ? AND document_id = ?", id, documentID).Delete(&model.AgentKnowledgeChunk{}).Error; e != nil {
			return e
		}
		if e := scoped(tx, facts).Where("knowledge_base_id = ? AND id = ?", id, documentID).Delete(&model.AgentKnowledgeDocument{}).Error; e != nil {
			return e
		}
		if e := updateCounts(tx, facts, base, -1, -doc.ChunkCount, -doc.CharacterCount); e != nil {
			return e
		}
		if e := model.EnqueueKnowledgeIndex(tx, workspaceID, facts.TeamID, id, documentID, doc.Revision, model.KnowledgeIndexDeleteDocument, nil); e != nil {
			return e
		}
		return audit(tx, facts, id, documentID, "delete_document", doc.Revision)
	})
}
func (r *Repository) Candidates(ctx context.Context, workspaceID int64, ids []int64) (result []agenttypes.KnowledgeChunk, err error) {
	err = r.withWorkspace(ctx, workspaceID, true, func(tx *gorm.DB, facts *model.AgentWorkspaceWriteFacts) error {
		var e error
		result, e = model.ListAgentKnowledgeCandidates(tx, model.AgentScope{WorkspaceID: workspaceID, TeamID: facts.TeamID}, ids)
		return e
	})
	return
}
