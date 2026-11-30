package agentknowledge

import (
	"context"
	"errors"
	"fmt"

	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/service/agentknowledge/retrieval"
	"gorm.io/gorm"
	"gorm.io/gorm/logger"
)

func ReadIndexGeneration(ctx context.Context, db *gorm.DB) (model.AgentKnowledgeGenerationState, error) {
	state, err := model.ReadKnowledgeGenerationState(ctx, db)
	if errors.Is(err, gorm.ErrRecordNotFound) {
		profile, configErr := retrieval.PrimaryProfile()
		return model.AgentKnowledgeGenerationState{ActiveProfile: profile, LegacyProfile: profile}, configErr
	}
	return state, err
}

func StageIndexGeneration(ctx context.Context, db *gorm.DB) (model.AgentKnowledgeGenerationState, error) {
	var empty model.AgentKnowledgeGenerationState
	if !retrieval.Enabled() || !retrieval.GenerationEnabled() {
		return empty, errors.New("enable RAG_VECTOR_ENABLED and RAG_VECTOR_GENERATIONS on the deployment")
	}
	profile, err := retrieval.CandidateProfile()
	if err != nil || profile == "" {
		return empty, errors.New("configure a separate RAG_CANDIDATE profile")
	}
	state, err := model.ReadKnowledgeGenerationState(ctx, db)
	if errors.Is(err, gorm.ErrRecordNotFound) {
		legacy, profileErr := retrieval.PrimaryProfile()
		if profileErr != nil || legacy == "" {
			return empty, errors.New("the current primary index profile must be configured")
		}
		state, err = model.EnsureKnowledgeGenerationState(ctx, db, legacy)
	}
	if err != nil {
		return state, err
	}
	if err := retrieval.CheckProfile(state.ActiveProfile); err != nil {
		return state, errors.New("the active index profile must remain available")
	}
	return model.StageKnowledgeGeneration(ctx, db, state.Version, profile)
}

func VerifyIndexGeneration(ctx context.Context, db *gorm.DB) (model.AgentKnowledgeGenerationState, error) {
	state, err := model.ReadKnowledgeGenerationState(ctx, db)
	if err != nil {
		return state, err
	}
	return verifyIndexTarget(ctx, db, state, state.CandidateProfile)
}

func verifyIndexTarget(ctx context.Context, db *gorm.DB, state model.AgentKnowledgeGenerationState, profile string) (model.AgentKnowledgeGenerationState, error) {
	if profile == "" {
		return state, errors.New("no index generation is available for verification")
	}
	counts, err := model.KnowledgeGenerationCoverage(ctx, db, profile)
	if err != nil {
		return state, err
	}
	if counts.Pending > 0 || counts.Completed != counts.Documents {
		return state, fmt.Errorf("index backfill pending: %d of %d documents complete, %d unfinished tasks", counts.Completed, counts.Documents, counts.Pending)
	}
	if err := verifyIndexVectors(ctx, db, profile); err != nil {
		failed, saveErr := model.VerifyKnowledgeGeneration(ctx, db, state.Version, state.MutationEpoch, profile, "physical_verification_failed")
		return failed, errors.Join(err, saveErr)
	}
	return model.VerifyKnowledgeGeneration(ctx, db, state.Version, state.MutationEpoch, profile, "")
}

func verifyIndexVectors(ctx context.Context, db *gorm.DB, profile string) error {
	if err := retrieval.ProbeProfile(ctx, profile); err != nil {
		return fmt.Errorf("index dependency probe: %w", err)
	}
	db = db.Session(&gorm.Session{Context: ctx, Logger: logger.Discard})
	var cursor int64
	for ctx.Err() == nil {
		var bases []model.AgentKnowledgeBase
		if err := db.Select("id", "workspace_id", "team_id").Where("id > ?", cursor).Order("id").Limit(32).Find(&bases).Error; err != nil {
			return err
		}
		if len(bases) == 0 {
			return nil
		}
		for _, base := range bases {
			scope := model.AgentScope{WorkspaceID: base.WorkspaceID, TeamID: base.TeamID}
			chunks, err := model.ListAgentKnowledgeCandidates(db, scope, []int64{base.ID})
			if err != nil {
				return err
			}
			if err := retrieval.VerifyProfile(ctx, profile, base.WorkspaceID, chunks); err != nil {
				return fmt.Errorf("index vector verification for knowledge base %d: %w", base.ID, err)
			}
			cursor = base.ID
		}
	}
	return ctx.Err()
}

func PromoteIndexGeneration(ctx context.Context, db *gorm.DB) (model.AgentKnowledgeGenerationState, error) {
	state, err := model.ReadKnowledgeGenerationState(ctx, db)
	if err != nil {
		return state, err
	}
	if state.CandidateProfile == "" || state.VerifiedProfile != state.CandidateProfile || state.VerifiedEpoch != state.MutationEpoch {
		return state, errors.New("verify the candidate against the current knowledge revision before promotion")
	}
	if err := retrieval.CheckProfile(state.ActiveProfile); err != nil {
		return state, errors.New("keep the active profile configured for rollback")
	}
	// The collection may have changed independently since the proof was
	// recorded. Recheck the physical rows immediately before the SQL fence.
	if err := verifyIndexVectors(ctx, db, state.CandidateProfile); err != nil {
		failed, saveErr := model.VerifyKnowledgeGeneration(ctx, db, state.Version, state.MutationEpoch, state.CandidateProfile, "physical_verification_failed")
		return failed, errors.Join(fmt.Errorf("candidate verification failed: %w", err), saveErr)
	}
	return model.PromoteKnowledgeGeneration(ctx, db, state.Version)
}

func RollbackIndexGeneration(ctx context.Context, db *gorm.DB) (model.AgentKnowledgeGenerationState, error) {
	state, err := model.ReadKnowledgeGenerationState(ctx, db)
	if err != nil {
		return state, err
	}
	verified, err := verifyIndexTarget(ctx, db, state, state.PreviousProfile)
	if err != nil {
		return verified, err
	}
	return model.RollbackKnowledgeGeneration(ctx, db, verified.Version)
}
