package agentknowledge

import (
	"context"
	"strconv"
	"strings"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/service/agentknowledge/application"
	agenttypes "github.com/QuantumNous/new-api/types/agent"
	"gorm.io/gorm"
)

// Derivation imports a successful, caller-owned run, never client-supplied
// generated text. Its source and run are checked again in Upload's transaction.
func (r *Repository) Derive(ctx context.Context, workspaceID, baseID, documentID, revision, runID int64, options agenttypes.KnowledgeSplitOptions, key string) (agenttypes.KnowledgeDocumentDetail, error) {
	var prepared application.PreparedDocument
	err := r.withWorkspace(ctx, workspaceID, true, func(tx *gorm.DB, facts *model.AgentWorkspaceWriteFacts) error {
		if _, err := loadBase(tx, facts, baseID); err != nil {
			return err
		}
		text, err := derivedRunContent(tx, facts, baseID, documentID, revision, runID)
		if err != nil {
			return err
		}
		prepared, err = application.PrepareDocument("refinement-"+strconv.FormatInt(documentID, 10)+"-"+strconv.FormatInt(runID, 10)+".md", []byte(text), options)
		if err != nil {
			return err
		}
		prepared.SourceDocumentID, prepared.SourceRunID, prepared.SourceRevision = documentID, runID, revision
		return nil
	})
	if err != nil {
		return agenttypes.KnowledgeDocumentDetail{}, err
	}
	return r.Upload(ctx, workspaceID, baseID, prepared, key)
}

func validateDerivedDocument(tx *gorm.DB, facts *model.AgentWorkspaceWriteFacts, baseID int64, prepared application.PreparedDocument) error {
	if prepared.SourceDocumentID == 0 && prepared.SourceRunID == 0 && prepared.SourceRevision == 0 {
		return nil
	}
	text, err := derivedRunContent(tx, facts, baseID, prepared.SourceDocumentID, prepared.SourceRevision, prepared.SourceRunID)
	if err != nil {
		return err
	}
	expected, err := application.PrepareDocument(prepared.Name, []byte(text), prepared.Options)
	if err != nil {
		return err
	}
	if expected.Content != prepared.Content || expected.ContentHash != prepared.ContentHash {
		return agenttypes.NewError(agenttypes.InvalidArgument, nil)
	}
	return nil
}

func derivedRunContent(tx *gorm.DB, facts *model.AgentWorkspaceWriteFacts, baseID, documentID, revision, runID int64) (string, error) {
	invalid := agenttypes.NewInvalidArgument("run_id", "Choose a successful refinement run for the current source document")
	if documentID < 1 || revision < 1 || runID < 1 {
		return "", invalid
	}
	source, err := loadDocument(tx, facts, baseID, documentID)
	if err != nil {
		return "", err
	}
	if source.Revision != revision {
		return "", agenttypes.NewError(agenttypes.DraftRevisionConflict, nil)
	}
	var run model.AgentRun
	if err := scoped(tx, facts).Where("id = ? AND created_by = ?", runID, facts.UserID).Take(&run).Error; err != nil {
		return "", err
	}
	if run.Status != model.AgentRunStatusSucceeded || run.ResultJSON == nil {
		return "", invalid
	}
	var metadata map[string]any
	if common.UnmarshalJsonStr(run.MetadataJSON, &metadata) != nil || metadata["knowledge_document_id"] != strconv.FormatInt(documentID, 10) || metadata["knowledge_content_hash"] != source.ContentHash {
		return "", invalid
	}
	purpose, _ := metadata["knowledge_refinement"].(string)
	if purpose != "summary" && purpose != "qa" && purpose != "features" {
		return "", invalid
	}
	chunkIDs, ok := metadata["knowledge_chunk_ids"].(string)
	if !ok {
		return "", invalid
	}
	ids := strings.Split(chunkIDs, ",")
	if len(ids) < 1 || len(ids) > 8 {
		return "", invalid
	}
	var input struct {
		Text string `json:"text"`
	}
	if common.UnmarshalJsonStr(run.InputJSON, &input) != nil {
		return "", invalid
	}
	_, raw, found := strings.Cut(input.Text, "\nSelected sources:\n")
	var excerpts []struct {
		ID      string `json:"chunk_id"`
		Heading string `json:"heading"`
		Text    string `json:"text"`
	}
	if !found || common.UnmarshalJsonStr(raw, &excerpts) != nil || len(excerpts) != len(ids) {
		return "", invalid
	}
	seen := map[string]bool{}
	for index, id := range ids {
		number, e := strconv.ParseInt(id, 10, 64)
		if e != nil || number < 1 || strconv.FormatInt(number, 10) != id || seen[id] || excerpts[index].ID != id {
			return "", invalid
		}
		seen[id] = true
		var chunk model.AgentKnowledgeChunk
		if e := scoped(tx, facts).Where("id = ? AND document_id = ? AND knowledge_base_id = ?", number, documentID, baseID).Take(&chunk).Error; e != nil {
			return "", invalid
		}
		if excerpts[index].Text != chunk.Content || excerpts[index].Heading != chunk.Heading {
			return "", invalid
		}
	}
	var result struct {
		Text string `json:"text"`
	}
	if common.UnmarshalJsonStr(*run.ResultJSON, &result) != nil || strings.TrimSpace(result.Text) == "" {
		return "", invalid
	}
	return result.Text, nil
}
