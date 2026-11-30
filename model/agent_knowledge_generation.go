package model

import (
	"context"
	"errors"
	"os"
	"strconv"
	"strings"
	"time"

	drivermysql "github.com/go-sql-driver/mysql"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

const (
	KnowledgeGenerationPreparing = "preparing"
	KnowledgeGenerationFailed    = "failed"
	KnowledgeGenerationReady     = "ready"
)

var (
	ErrKnowledgeGenerationConflict = errors.New("knowledge index selection or source epoch changed")
	ErrKnowledgeGenerationGate     = errors.New("knowledge index generation is not verified and caught up")
	ErrKnowledgeGenerationInvalid  = errors.New("invalid knowledge index generation")
	ErrKnowledgeGenerationRetired  = errors.New("retired knowledge index profile: configure a fresh index namespace")
)

// The runtime computes a fingerprint from its immutable embedding/index
// profile. Only these opaque identities and cutover proofs enter the main DB.
// LegacyProfile maps to jobs created before profile_id existed (the empty key).
type AgentKnowledgeGenerationState struct {
	ID               int64  `gorm:"primaryKey;autoIncrement:false" json:"-"`
	Version          int64  `gorm:"not null" json:"version"`
	MutationEpoch    int64  `gorm:"not null" json:"mutation_epoch"`
	LegacyProfile    string `gorm:"size:64;not null" json:"legacy_profile"`
	ActiveProfile    string `gorm:"size:64;not null" json:"active_profile"`
	PreviousProfile  string `gorm:"size:64;not null" json:"previous_profile"`
	CandidateProfile string `gorm:"size:64;not null" json:"candidate_profile"`
	CandidateStatus  string `gorm:"size:16;not null" json:"candidate_status"`
	VerifiedProfile  string `gorm:"size:64;not null" json:"verified_profile"`
	VerifiedEpoch    int64  `gorm:"not null" json:"verified_epoch"`
	LastErrorCode    string `gorm:"size:32;not null" json:"last_error_code"`
	UpdatedAt        int64  `gorm:"autoUpdateTime:false;not null" json:"updated_at"`
}

func (AgentKnowledgeGenerationState) TableName() string { return "ag_knowledge_generation_state" }

func (s AgentKnowledgeGenerationState) QueueProfile(profile string) string {
	if profile == s.LegacyProfile {
		return ""
	}
	return profile
}

func validGenerationProfile(s string) bool {
	if len(s) != 64 {
		return false
	}
	for _, c := range s {
		if !(c >= '0' && c <= '9' || c >= 'a' && c <= 'f') {
			return false
		}
	}
	return true
}

func generationRequested() bool {
	v, _ := strconv.ParseBool(strings.TrimSpace(os.Getenv("RAG_VECTOR_GENERATIONS")))
	return v
}

// Probe catalog metadata on the caller's connection: an absent relation aborts
// an entire PostgreSQL transaction, while a metadata error must not silently
// send writes only to the legacy generation.
func knowledgeGenerationTableExists(tx *gorm.DB) (bool, error) {
	var n int64
	var query string
	switch tx.Dialector.Name() {
	case "sqlite":
		query = "SELECT COUNT(*) FROM sqlite_master WHERE type='table' AND name='ag_knowledge_generation_state'"
	case "mysql":
		query = "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema=DATABASE() AND table_name='ag_knowledge_generation_state'"
	case "postgres":
		query = "SELECT CASE WHEN to_regclass('ag_knowledge_generation_state') IS NULL THEN 0 ELSE 1 END"
	default:
		return false, errors.New("unsupported knowledge index control database")
	}
	err := tx.Raw(query).Scan(&n).Error
	return n != 0, err
}

func missingGenerationTable(err error) bool {
	if err == nil {
		return false
	}
	var sqlState interface{ SQLState() string }
	if errors.As(err, &sqlState) && sqlState.SQLState() == "42P01" {
		return true
	}
	var mysqlErr *drivermysql.MySQLError
	if errors.As(err, &mysqlErr) && mysqlErr.Number == 1146 {
		return true
	}
	return strings.Contains(err.Error(), "no such table: ag_knowledge_generation_state")
}

func ReadKnowledgeGenerationState(ctx context.Context, db *gorm.DB) (s AgentKnowledgeGenerationState, err error) {
	if db == nil {
		return s, ErrKnowledgeGenerationInvalid
	}
	err = db.WithContext(ctx).Where("id = ?", 1).Take(&s).Error
	if !generationRequested() && missingGenerationTable(err) {
		err = gorm.ErrRecordNotFound
	}
	return s, err
}

// A write lock on the singleton orders control operations with source changes.
// UPDATE obtains a SQLite writer reservation. A locking read sees the latest
// selector even for a MySQL transaction that previously read an older snapshot.
func lockKnowledgeGeneration(tx *gorm.DB) (s AgentKnowledgeGenerationState, err error) {
	err = tx.Model(&AgentKnowledgeGenerationState{}).Where("id = 1").UpdateColumn("version", gorm.Expr("version")).Error
	if err != nil {
		return s, err
	}
	err = tx.Clauses(clause.Locking{Strength: "UPDATE"}).Where("id = 1").Take(&s).Error
	return s, err
}

func EnsureKnowledgeGenerationState(ctx context.Context, db *gorm.DB, legacyProfile string) (s AgentKnowledgeGenerationState, err error) {
	if db == nil || !validGenerationProfile(legacyProfile) {
		return s, ErrKnowledgeGenerationInvalid
	}
	err = db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		initial := AgentKnowledgeGenerationState{ID: 1, Version: 1, LegacyProfile: legacyProfile, ActiveProfile: legacyProfile, VerifiedEpoch: -1, UpdatedAt: time.Now().UnixMilli()}
		if err := tx.Clauses(clause.OnConflict{DoNothing: true}).Create(&initial).Error; err != nil {
			return err
		}
		var e error
		s, e = lockKnowledgeGeneration(tx)
		if e == nil && s.LegacyProfile != legacyProfile {
			return ErrKnowledgeGenerationConflict
		}
		return e
	})
	return s, err
}

type KnowledgeGenerationCounts struct {
	Documents int64 `json:"documents"`
	Completed int64 `json:"completed"`
	Pending   int64 `json:"pending"`
}

func generationCounts(tx *gorm.DB, queueProfile string) (counts KnowledgeGenerationCounts, err error) {
	// Receipts are unique for this incarnation of the document. Retired rows
	// cannot pass coverage for a re-split, another workspace or a deleted base.
	const current = `SELECT COUNT(*) AS documents, COUNT(j.id) AS completed FROM ag_knowledge_documents AS d
		LEFT JOIN ag_knowledge_index_jobs AS j ON j.workspace_id=d.workspace_id AND j.team_id=d.team_id
		AND j.knowledge_base_id=d.knowledge_base_id AND j.document_id=d.id AND j.revision=d.revision
		AND j.operation=? AND j.profile_id=? AND j.repair_key=? AND j.status=?`
	err = tx.Raw(current, KnowledgeIndexUpsert, queueProfile, queueProfile, KnowledgeIndexComplete).Scan(&counts).Error
	if err != nil {
		return counts, err
	}
	err = tx.Model(&AgentKnowledgeIndexJob{}).Where("profile_id = ? AND status <> ?", queueProfile, KnowledgeIndexComplete).Count(&counts.Pending).Error
	return counts, err
}

func KnowledgeGenerationCoverage(ctx context.Context, db *gorm.DB, profile string) (counts KnowledgeGenerationCounts, err error) {
	if !validGenerationProfile(profile) {
		return counts, ErrKnowledgeGenerationInvalid
	}
	s, err := ReadKnowledgeGenerationState(ctx, db)
	if err != nil {
		return counts, err
	}
	return generationCounts(db.WithContext(ctx), s.QueueProfile(profile))
}

// Edits share the CAS and transaction boundary. The closure never performs
// model, network or vector-store calls while SQL owns the write lock.
func updateKnowledgeGeneration(ctx context.Context, db *gorm.DB, version int64, apply func(*gorm.DB, *AgentKnowledgeGenerationState) error) (s AgentKnowledgeGenerationState, err error) {
	if db == nil || version < 1 {
		return s, ErrKnowledgeGenerationInvalid
	}
	err = db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		var e error
		s, e = lockKnowledgeGeneration(tx)
		if e != nil {
			return e
		}
		if s.Version != version {
			return ErrKnowledgeGenerationConflict
		}
		if e = apply(tx, &s); e != nil {
			return e
		}
		s.Version++
		s.UpdatedAt = time.Now().UnixMilli()
		res := tx.Model(&AgentKnowledgeGenerationState{}).Select("version", "active_profile", "previous_profile", "candidate_profile", "candidate_status", "verified_profile", "verified_epoch", "last_error_code", "updated_at").Where("id = 1 AND version = ? AND mutation_epoch = ?", version, s.MutationEpoch).Updates(&s)
		if res.Error != nil {
			return res.Error
		}
		if res.RowsAffected != 1 {
			return ErrKnowledgeGenerationConflict
		}
		return nil
	})
	return s, err
}

func StageKnowledgeGeneration(ctx context.Context, db *gorm.DB, version int64, profile string) (AgentKnowledgeGenerationState, error) {
	return updateKnowledgeGeneration(ctx, db, version, func(tx *gorm.DB, s *AgentKnowledgeGenerationState) error {
		if !validGenerationProfile(profile) || profile == s.ActiveProfile || profile == s.PreviousProfile {
			return ErrKnowledgeGenerationInvalid
		}
		if profile != s.CandidateProfile {
			if profile == s.LegacyProfile {
				return ErrKnowledgeGenerationRetired
			}
			// A retired namespace stopped receiving source deletions. Its durable
			// receipts distinguish it from a never-used candidate after a restart.
			var receipts []int64
			if err := tx.Model(&AgentKnowledgeIndexJob{}).Where("profile_id = ?", profile).Limit(1).Pluck("id", &receipts).Error; err != nil {
				return err
			}
			if len(receipts) != 0 {
				return ErrKnowledgeGenerationRetired
			}
		}
		s.CandidateProfile, s.CandidateStatus = profile, KnowledgeGenerationPreparing
		s.VerifiedProfile, s.VerifiedEpoch, s.LastErrorCode = "", -1, ""
		return nil
	})
}

func knowledgeCoverageGate(tx *gorm.DB, queueProfile string) error {
	c, err := generationCounts(tx, queueProfile)
	if err != nil {
		return err
	}
	if c.Completed != c.Documents || c.Pending != 0 {
		return ErrKnowledgeGenerationGate
	}
	return nil
}

// VerifyKnowledgeGeneration accepts the result of a physical probe performed
// outside SQL for the supplied selector version and source epoch. Both gates
// are checked again when the operator actually switches reads.
func VerifyKnowledgeGeneration(ctx context.Context, db *gorm.DB, version, epoch int64, profile, failureCode string) (AgentKnowledgeGenerationState, error) {
	return updateKnowledgeGeneration(ctx, db, version, func(tx *gorm.DB, s *AgentKnowledgeGenerationState) error {
		if !validGenerationProfile(profile) || profile != s.CandidateProfile && profile != s.PreviousProfile {
			return ErrKnowledgeGenerationInvalid
		}
		if epoch != s.MutationEpoch {
			return ErrKnowledgeGenerationConflict
		}
		// The single proof slot certifies one destination. Revalidating the
		// retained previous generation invalidates a candidate's older proof.
		if profile == s.PreviousProfile && s.CandidateStatus == KnowledgeGenerationReady {
			s.CandidateStatus = KnowledgeGenerationPreparing
		}
		if failureCode != "" {
			s.VerifiedProfile, s.VerifiedEpoch, s.LastErrorCode = "", -1, "probe_failed"
			if profile == s.CandidateProfile {
				s.CandidateStatus = KnowledgeGenerationFailed
			}
			return nil
		}
		if err := knowledgeCoverageGate(tx, s.QueueProfile(profile)); err != nil {
			return err
		}
		s.VerifiedProfile, s.VerifiedEpoch, s.LastErrorCode = profile, epoch, ""
		if profile == s.CandidateProfile {
			s.CandidateStatus = KnowledgeGenerationReady
		}
		return nil
	})
}

func PromoteKnowledgeGeneration(ctx context.Context, db *gorm.DB, version int64) (AgentKnowledgeGenerationState, error) {
	return switchKnowledgeGeneration(ctx, db, version, false)
}

func RollbackKnowledgeGeneration(ctx context.Context, db *gorm.DB, version int64) (AgentKnowledgeGenerationState, error) {
	return switchKnowledgeGeneration(ctx, db, version, true)
}

func switchKnowledgeGeneration(ctx context.Context, db *gorm.DB, version int64, rollback bool) (AgentKnowledgeGenerationState, error) {
	return updateKnowledgeGeneration(ctx, db, version, func(tx *gorm.DB, s *AgentKnowledgeGenerationState) error {
		target := s.CandidateProfile
		if rollback {
			target = s.PreviousProfile
		} else if s.CandidateStatus != KnowledgeGenerationReady {
			return ErrKnowledgeGenerationGate
		}
		if target == "" || s.VerifiedProfile != target || s.VerifiedEpoch != s.MutationEpoch {
			return ErrKnowledgeGenerationGate
		}
		if err := knowledgeCoverageGate(tx, s.QueueProfile(target)); err != nil {
			return err
		}
		s.ActiveProfile, s.PreviousProfile = target, s.ActiveProfile
		if !rollback {
			s.CandidateProfile, s.CandidateStatus = "", ""
		} else if s.CandidateStatus == KnowledgeGenerationReady {
			s.CandidateStatus = KnowledgeGenerationPreparing
		}
		s.VerifiedProfile, s.VerifiedEpoch, s.LastErrorCode = "", -1, ""
		return nil
	})
}
