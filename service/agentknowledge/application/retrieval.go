package application

import (
	"context"
	"errors"
	"slices"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/service/agentknowledge/retrieval"
	agenttypes "github.com/QuantumNous/new-api/types/agent"
	"gorm.io/gorm"
	"gorm.io/gorm/logger"
)

func Retrieve(ctx context.Context, db *gorm.DB, workspaceID int64, query string, candidates []agenttypes.KnowledgeChunk, topK, maxChars int) agenttypes.KnowledgeSearchResult {
	if !retrieval.Enabled() || db == nil || len(candidates) == 0 {
		return retrieval.Search(ctx, workspaceID, candidates, query, topK, maxChars, Rank)
	}
	state, err := model.ReadKnowledgeGenerationState(ctx, db.Session(&gorm.Session{Logger: logger.Discard}))
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return retrieval.Search(ctx, workspaceID, candidates, query, topK, maxChars, Rank)
	}
	if err != nil {
		result := Rank(query, candidates, topK, maxChars)
		result.Degraded = true
		return result
	}
	ctx, cancel := context.WithTimeout(ctx, 12*time.Second)
	defer cancel()
	result, err := retrieval.SearchProfile(ctx, state.ActiveProfile, workspaceID, candidates, query, topK, maxChars, Rank)
	if err != nil && state.PreviousProfile != "" && ctx.Err() == nil {
		fallback, fallbackErr := retrieval.SearchProfile(ctx, state.PreviousProfile, workspaceID, candidates, query, topK, maxChars, Rank)
		if fallbackErr == nil {
			return fallback
		}
	}
	return result
}

// CurrentRetrieval accepts a ranked snapshot only while all authorized source
// rows still match. Concurrent edits use the current SQL rows immediately.
func CurrentRetrieval(result agenttypes.KnowledgeSearchResult, query string, snapshot, current []agenttypes.KnowledgeChunk, topK, maxChars int) agenttypes.KnowledgeSearchResult {
	if slices.Equal(snapshot, current) {
		return result
	}
	result = Rank(query, current, topK, maxChars)
	result.Degraded = true
	return result
}

// EncodeRunRetrieval keeps whole citations within the Run and workflow payload.
func EncodeRunRetrieval(result agenttypes.KnowledgeSearchResult) (string, error) {
	for {
		wire, err := common.Marshal(result)
		if err != nil {
			return "", err
		}
		if len(wire) <= 8000 {
			return string(wire), nil
		}
		if len(result.Hits) == 0 {
			return "", agenttypes.NewError(agenttypes.PayloadTooLarge, nil)
		}
		result.Hits = result.Hits[:len(result.Hits)-1]
	}
}
