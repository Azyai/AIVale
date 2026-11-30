package model

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"errors"
	"fmt"
	"slices"
	"strconv"
	"strings"
	"time"

	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

const (
	KnowledgeIndexUpsert         = "upsert"
	KnowledgeIndexDeleteChunks   = "delete_chunks"
	KnowledgeIndexDeleteDocument = "delete_document"
	KnowledgeIndexDeleteBase     = "delete_base"

	KnowledgeIndexPending  = "pending"
	KnowledgeIndexRunning  = "running"
	KnowledgeIndexRetry    = "retry"
	KnowledgeIndexComplete = "complete"
)

// AgentKnowledgeIndexJob is a primary-database outbox. Its immutable intent
// references only SQL identifiers; source content, model credentials and raw
// provider errors never belong in queue records. Completed rows are receipts
// so replay or incremental backfill cannot repeat the same document revision.
type AgentKnowledgeIndexJob struct {
	ID              int64  `gorm:"primaryKey;index:ix_ag_kindex_order,priority:5"`
	WorkspaceID     int64  `gorm:"not null;uniqueIndex:ux_ag_kindex_intent,priority:1;index:ix_ag_kindex_order,priority:1"`
	TeamID          int64  `gorm:"not null;uniqueIndex:ux_ag_kindex_intent,priority:2;index:ix_ag_kindex_order,priority:2"`
	KnowledgeBaseID int64  `gorm:"not null;uniqueIndex:ux_ag_kindex_intent,priority:3;index:ix_ag_kindex_order,priority:3"`
	DocumentID      int64  `gorm:"not null;uniqueIndex:ux_ag_kindex_intent,priority:4"`
	Revision        int64  `gorm:"not null;uniqueIndex:ux_ag_kindex_intent,priority:5"`
	Operation       string `gorm:"size:24;not null;uniqueIndex:ux_ag_kindex_intent,priority:6"`
	ProfileID       string `gorm:"size:64;not null;default:'';index:ix_ag_kindex_profile_state,priority:1"`
	RepairKey       string `gorm:"size:128;not null;uniqueIndex:ux_ag_kindex_intent,priority:7" json:"-"`
	RetiredChunkIDs string `gorm:"type:text;not null"`
	Status          string `gorm:"size:12;not null;index:ix_ag_kindex_due,priority:1;index:ix_ag_kindex_lease,priority:1;index:ix_ag_kindex_order,priority:4;index:ix_ag_kindex_profile_state,priority:2"`
	Attempts        int    `gorm:"not null"`
	NextAttemptAt   int64  `gorm:"not null;index:ix_ag_kindex_due,priority:2"`
	LeaseUntil      int64  `gorm:"not null;index:ix_ag_kindex_lease,priority:2"`
	LeaseToken      string `gorm:"size:32;not null" json:"-"`
	LastErrorCode   string `gorm:"size:32;not null"`
	CreatedAt       int64  `gorm:"autoCreateTime:false;not null"`
	UpdatedAt       int64  `gorm:"autoUpdateTime:false;not null"`
}

func (AgentKnowledgeIndexJob) TableName() string { return "ag_knowledge_index_jobs" }

// ChunkIDs decodes the exact retired SQL rows of a re-split. Reject a bad
// stored payload rather than allowing an empty list to mean a broader deletion.
func (j *AgentKnowledgeIndexJob) ChunkIDs() ([]int64, error) {
	if j.Operation != KnowledgeIndexDeleteChunks {
		if j.RetiredChunkIDs != "" {
			return nil, errors.New("unexpected knowledge index chunk IDs")
		}
		return nil, nil
	}
	if len(j.RetiredChunkIDs) == 0 || len(j.RetiredChunkIDs) > 250*21 {
		return nil, errors.New("invalid retired knowledge chunks")
	}
	parts := strings.Split(j.RetiredChunkIDs, ",")
	if len(parts) > 250 {
		return nil, errors.New("too many retired knowledge chunks")
	}
	ids := make([]int64, len(parts))
	for i, part := range parts {
		id, err := strconv.ParseInt(part, 10, 64)
		if err != nil || id < 1 || part != strconv.FormatInt(id, 10) || i > 0 && id <= ids[i-1] {
			return nil, errors.New("invalid retired knowledge chunk ID")
		}
		ids[i] = id
	}
	return ids, nil
}

// EnqueueKnowledgeIndex must use the caller's source mutation transaction.
// Deletion intents deliberately outlive the removed document/base. Identical
// events are idempotent, including when replayed after successful completion.
func EnqueueKnowledgeIndex(tx *gorm.DB, workspaceID, teamID, baseID, documentID, revision int64, operation string, chunkIDs []int64) error {
	if tx == nil {
		return ErrKnowledgeGenerationInvalid
	}
	// Legacy isolated fixtures do not have the control table. Probe its catalog
	// before a write: querying an absent table aborts a PostgreSQL transaction.
	if !generationRequested() {
		exists, err := knowledgeGenerationTableExists(tx)
		if err != nil {
			return err
		}
		if !exists {
			return EnqueueKnowledgeIndexForProfile(tx, "", workspaceID, teamID, baseID, documentID, revision, operation, chunkIDs)
		}
	}
	apply := func(tx *gorm.DB) error {
		s, err := lockKnowledgeGeneration(tx)
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return EnqueueKnowledgeIndexForProfile(tx, "", workspaceID, teamID, baseID, documentID, revision, operation, chunkIDs)
		}
		if err != nil {
			return err
		}
		updates := map[string]any{"mutation_epoch": gorm.Expr("mutation_epoch + 1"), "verified_epoch": -1, "verified_profile": ""}
		if s.CandidateStatus == KnowledgeGenerationReady {
			updates["candidate_status"] = KnowledgeGenerationPreparing
		}
		if err = tx.Model(&AgentKnowledgeGenerationState{}).Where("id = 1").UpdateColumns(updates).Error; err != nil {
			return err
		}
		for _, profile := range []string{s.ActiveProfile, s.CandidateProfile, s.PreviousProfile} {
			if profile != "" {
				if err := EnqueueKnowledgeIndexForProfile(tx, s.QueueProfile(profile), workspaceID, teamID, baseID, documentID, revision, operation, chunkIDs); err != nil {
					return err
				}
			}
		}
		return nil
	}
	if _, inTransaction := tx.Statement.ConnPool.(gorm.TxCommitter); inTransaction {
		return apply(tx)
	}
	return tx.Transaction(apply)
}

// EnqueueKnowledgeIndexForProfile seeds one physical queue and does not modify
// the source epoch. The legacy queue uses an empty profile and repair key.
func EnqueueKnowledgeIndexForProfile(tx *gorm.DB, profile string, workspaceID, teamID, baseID, documentID, revision int64, operation string, chunkIDs []int64) error {
	return enqueueKnowledgeIndex(tx, workspaceID, teamID, baseID, documentID, revision, operation, chunkIDs, profile, profile)
}

// EnqueueKnowledgeIndexRepair preregisters inspection of the exact chunks an
// upsert attempt could write, before its external request. A repair deletes
// only identifiers that are no longer present in the canonical source.
func EnqueueKnowledgeIndexRepair(tx *gorm.DB, source *AgentKnowledgeIndexJob, chunkIDs []int64) error {
	return enqueueIndexRepair(tx, source, chunkIDs, "")
}

// EnqueueLateKnowledgeIndexRepair schedules a second inspection after an
// ambiguous result or lost lease. Its distinct key makes replay idempotent
// while preserving queue order even if the first repair already finished and
// newer work is running. Completed/in-flight rows are never reopened.
func EnqueueLateKnowledgeIndexRepair(tx *gorm.DB, source *AgentKnowledgeIndexJob, chunkIDs []int64) error {
	return enqueueIndexRepair(tx, source, chunkIDs, "/late")
}

func enqueueIndexRepair(tx *gorm.DB, source *AgentKnowledgeIndexJob, chunkIDs []int64, phase string) error {
	if source == nil || source.Operation != KnowledgeIndexUpsert || source.ID < 1 || source.Attempts < 1 || len(source.LeaseToken) != 32 {
		return errors.New("invalid knowledge index repair source")
	}
	if _, err := hex.DecodeString(source.LeaseToken); err != nil {
		return errors.New("invalid knowledge index repair fence")
	}
	key := source.LeaseToken + phase
	if source.ProfileID != "" {
		key = source.ProfileID + ":" + key
	}
	return enqueueKnowledgeIndex(tx, source.WorkspaceID, source.TeamID, source.KnowledgeBaseID, source.DocumentID, source.Revision, KnowledgeIndexDeleteChunks, chunkIDs, source.ProfileID, key)
}

func enqueueKnowledgeIndex(tx *gorm.DB, workspaceID, teamID, baseID, documentID, revision int64, operation string, chunkIDs []int64, profile, repairKey string) error {
	if tx == nil || workspaceID < 1 || teamID < 0 || baseID < 1 || revision < 1 || documentID < 0 || profile != "" && !validGenerationProfile(profile) {
		return errors.New("invalid knowledge index intent scope")
	}
	if (operation == KnowledgeIndexDeleteBase) != (documentID == 0) {
		return errors.New("invalid knowledge index document scope")
	}
	switch operation {
	case KnowledgeIndexUpsert, KnowledgeIndexDeleteDocument, KnowledgeIndexDeleteBase:
		if len(chunkIDs) > 0 {
			return errors.New("unexpected knowledge index chunk IDs")
		}
	case KnowledgeIndexDeleteChunks:
		if len(chunkIDs) < 1 || len(chunkIDs) > 250 {
			return errors.New("a retired chunk list of 1–250 IDs is required")
		}
	default:
		return errors.New("unknown knowledge index operation")
	}
	sorted := slices.Clone(chunkIDs)
	slices.Sort(sorted)
	parts := make([]string, len(sorted))
	for i, id := range sorted {
		if id < 1 || i > 0 && sorted[i-1] == id {
			return errors.New("invalid or repeated retired knowledge chunk ID")
		}
		parts[i] = strconv.FormatInt(id, 10)
	}
	now := time.Now().UnixMilli()
	job := AgentKnowledgeIndexJob{WorkspaceID: workspaceID, TeamID: teamID, KnowledgeBaseID: baseID, DocumentID: documentID, Revision: revision, Operation: operation, ProfileID: profile, RepairKey: repairKey, RetiredChunkIDs: strings.Join(parts, ","), Status: KnowledgeIndexPending, CreatedAt: now, UpdatedAt: now}
	if err := tx.Clauses(clause.OnConflict{DoNothing: true}).Create(&job).Error; err != nil {
		return err
	}
	// Only delete_chunks has a payload in addition to its natural key. In
	// particular, do not trust driver-specific affected-row counts on upsert.
	if operation == KnowledgeIndexDeleteChunks {
		var stored AgentKnowledgeIndexJob
		if err := tx.Select("retired_chunk_ids").Where("workspace_id=? AND team_id=? AND knowledge_base_id=? AND document_id=? AND revision=? AND operation=? AND repair_key=?", workspaceID, teamID, baseID, documentID, revision, operation, repairKey).Take(&stored).Error; err != nil {
			return err
		}
		if stored.RetiredChunkIDs != job.RetiredChunkIDs {
			return errors.New("conflicting retired chunks for knowledge index revision")
		}
	}
	return nil
}

// ClaimKnowledgeIndexJob grants one expiring lease. A base's first unfinished
// mutation must finish before any following mutation may run; other bases can
// make progress while that mutation is leased or backing off. The conditional
// UPDATE is the ownership boundary across SQLite, MySQL and PostgreSQL.
func ClaimKnowledgeIndexJob(ctx context.Context, db *gorm.DB, now time.Time, lease time.Duration) (*AgentKnowledgeIndexJob, error) {
	return ClaimKnowledgeIndexJobForProfile(ctx, db, "", now, lease)
}

func ClaimKnowledgeIndexJobForProfile(ctx context.Context, db *gorm.DB, profile string, now time.Time, lease time.Duration) (*AgentKnowledgeIndexJob, error) {
	if db == nil || lease < time.Millisecond || lease > time.Hour || profile != "" && !validGenerationProfile(profile) {
		return nil, errors.New("invalid knowledge index lease")
	}
	stamp := now.UnixMilli()
	const eligible = "((status IN ? AND next_attempt_at <= ?) OR (status = ? AND lease_until <= ?))"
	const ordered = `NOT EXISTS (SELECT 1 FROM ag_knowledge_index_jobs AS prior
		WHERE prior.workspace_id = ag_knowledge_index_jobs.workspace_id AND prior.team_id = ag_knowledge_index_jobs.team_id
		AND prior.knowledge_base_id = ag_knowledge_index_jobs.knowledge_base_id AND prior.profile_id = ag_knowledge_index_jobs.profile_id
		AND prior.id < ag_knowledge_index_jobs.id AND prior.status IN ?)`
	ready := []string{KnowledgeIndexPending, KnowledgeIndexRetry}
	unfinished := []string{KnowledgeIndexPending, KnowledgeIndexRunning, KnowledgeIndexRetry}
	for range 4 {
		var job AgentKnowledgeIndexJob
		err := db.WithContext(ctx).Where("profile_id = ?", profile).Where(eligible, ready, stamp, KnowledgeIndexRunning, stamp).
			Where(ordered, unfinished).Order("id ASC").Take(&job).Error
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return nil, nil
		}
		if err != nil {
			return nil, err
		}
		var nonce [16]byte
		if _, err := rand.Read(nonce[:]); err != nil {
			return nil, err
		}
		job.Status, job.LeaseToken, job.LeaseUntil = KnowledgeIndexRunning, hex.EncodeToString(nonce[:]), now.Add(lease).UnixMilli()
		previousAttempts := job.Attempts
		job.Attempts = min(previousAttempts, 1_000_000_000) + 1
		job.UpdatedAt = stamp
		res := db.WithContext(ctx).Model(&AgentKnowledgeIndexJob{}).Where("id = ? AND attempts = ?", job.ID, previousAttempts).
			Where(eligible, ready, stamp, KnowledgeIndexRunning, stamp).
			Updates(map[string]any{"status": job.Status, "attempts": job.Attempts, "lease_token": job.LeaseToken, "lease_until": job.LeaseUntil, "updated_at": stamp})
		if res.Error != nil {
			return nil, res.Error
		}
		if res.RowsAffected == 1 {
			return &job, nil
		}
	}
	return nil, nil
}

func ownedIndexLease(ctx context.Context, db *gorm.DB, job *AgentKnowledgeIndexJob, now time.Time) (*gorm.DB, error) {
	if db == nil || job == nil || job.ID < 1 || job.LeaseToken == "" || job.Attempts < 1 {
		return nil, errors.New("invalid knowledge index job lease")
	}
	return db.WithContext(ctx).Model(&AgentKnowledgeIndexJob{}).Where("id = ? AND status = ? AND lease_token = ? AND lease_until > ?", job.ID, KnowledgeIndexRunning, job.LeaseToken, now.UnixMilli()), nil
}

func OwnsKnowledgeIndexJob(ctx context.Context, db *gorm.DB, job *AgentKnowledgeIndexJob, now time.Time) (bool, error) {
	lease, err := ownedIndexLease(ctx, db, job, now)
	if err != nil {
		return false, err
	}
	var n int64
	if err := lease.Count(&n).Error; err != nil {
		return false, err
	}
	return n == 1, nil
}

// FinishKnowledgeIndexJob applies only to the current, unexpired lease. An
// unavailable dependency is retried indefinitely with capped backoff, keeping
// deletion tombstones durable across outages. Only fixed error codes persist.
func FinishKnowledgeIndexJob(ctx context.Context, db *gorm.DB, job *AgentKnowledgeIndexJob, now time.Time, failureCode string) (bool, error) {
	lease, err := ownedIndexLease(ctx, db, job, now)
	if err != nil {
		return false, err
	}
	status, due := KnowledgeIndexComplete, int64(0)
	if failureCode != "" {
		status = KnowledgeIndexRetry
		switch failureCode {
		case "embedding_unavailable", "vector_index_unavailable", "source_unavailable", "invalid_job", "index_error":
		default:
			failureCode = "index_error"
		}
		delay := min(time.Duration(1<<min(job.Attempts-1, 12))*time.Second, time.Hour)
		due = now.Add(delay).UnixMilli()
	}
	res := lease.Updates(map[string]any{"status": status, "next_attempt_at": due, "lease_token": "", "lease_until": 0, "last_error_code": failureCode, "updated_at": now.UnixMilli()})
	if res.Error != nil {
		return false, fmt.Errorf("finish knowledge index job: %w", res.Error)
	}
	return res.RowsAffected == 1, nil
}
