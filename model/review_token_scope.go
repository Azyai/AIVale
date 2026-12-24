package model

import (
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"os"
	"slices"
	"strconv"
	"strings"

	"github.com/QuantumNous/new-api/common"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

// Enrollment is sticky even if a Key only served ordinary requests between
// two restarts. No balance, credential or permission lives in this table.
type ReviewTokenEnrollment struct {
	TokenID int `gorm:"primaryKey;autoIncrement:false"`
}

func (ReviewTokenEnrollment) TableName() string { return "review_token_enrollments" }

// The master publishes the routing generation and its enrollments in one
// transaction. A configuration change requires a coordinated stop and drain
// of the old writers. This row cannot drain another process's in-memory batch.
type ReviewTokenPolicy struct {
	ID         int    `gorm:"primaryKey;autoIncrement:false"`
	Generation int64  `gorm:"not null"`
	ConfigHash string `gorm:"size:64;not null"`
}

func (ReviewTokenPolicy) TableName() string { return "review_token_policies" }

type reviewTokenScope struct {
	policy      ReviewTokenPolicy
	enabled     bool
	personalAll bool
	ids         []int
}

var (
	// Only the local configuration is immutable. Membership is read from the
	// primary on every routing decision, including cache hits and new Keys.
	reviewScope            *reviewTokenScope
	errReviewPolicyChanged = errors.New("Wan token accounting policy is unavailable or differs across nodes")
)

func configuredReviewScope() (*reviewTokenScope, error) {
	s := &reviewTokenScope{}
	switch os.Getenv("VSTECS_WAN3_SUBMIT_REVIEW") {
	case "true":
		s.enabled = true
	case "", "false":
	default:
		return nil, errors.New("invalid VSTECS_WAN3_SUBMIT_REVIEW")
	}
	generation := int64(1)
	if raw := os.Getenv("VSTECS_WAN3_REVIEW_GENERATION"); raw != "" {
		n, err := strconv.ParseInt(raw, 10, 64)
		if err != nil || n <= 0 || strconv.FormatInt(n, 10) != raw {
			return nil, errors.New("VSTECS_WAN3_REVIEW_GENERATION must be a positive integer")
		}
		generation = n
	}
	mode := os.Getenv("VSTECS_WAN3_REVIEW_TOKEN_SCOPE")
	if !s.enabled {
		mode = "disabled"
	} else if mode == "" {
		mode = "limited"
	} else if mode != "limited" && mode != "personal_all" {
		return nil, errors.New("invalid VSTECS_WAN3_REVIEW_TOKEN_SCOPE")
	}
	s.personalAll = mode == "personal_all"
	if configured := os.Getenv("VSTECS_WAN3_REVIEW_TOKEN_IDS"); s.enabled && configured != "" {
		if s.personalAll {
			return nil, errors.New("personal_all cannot be combined with VSTECS_WAN3_REVIEW_TOKEN_IDS")
		}
		for raw := range strings.SplitSeq(configured, ",") {
			raw = strings.TrimSpace(raw)
			id, err := strconv.Atoi(raw)
			if err != nil || id <= 0 || strconv.Itoa(id) != raw {
				return nil, errors.New("VSTECS_WAN3_REVIEW_TOKEN_IDS requires positive decimal personal token IDs")
			}
			s.ids = append(s.ids, id)
		}
		slices.Sort(s.ids)
		s.ids = slices.Compact(s.ids)
	}
	var config strings.Builder
	config.WriteString(mode)
	for _, id := range s.ids {
		config.WriteString("/" + strconv.Itoa(id))
	}
	sum := sha256.Sum256([]byte(config.String()))
	s.policy = ReviewTokenPolicy{ID: 1, Generation: generation, ConfigHash: hex.EncodeToString(sum[:])}
	return s, nil
}

// Preserve the first candidate's history, including soft-deleted Keys that
// still own holds. A newly enabled personal_all cutover also enrolls the
// existing personal inventory. Do not load credentials or unbounded ID lists.
func (s *reviewTokenScope) enrollExisting(tx *gorm.DB) error {
	store := func(ids []int) error {
		rows := make([]ReviewTokenEnrollment, 0, len(ids))
		for _, id := range ids {
			rows = append(rows, ReviewTokenEnrollment{TokenID: id})
		}
		return tx.Clauses(clause.OnConflict{DoNothing: true}).Create(&rows).Error
	}
	for last := 0; ; {
		var ids []int
		if err := tx.Model(&TaskSubmitReview{}).Where("plugin_key = ? AND token_id > ?", "vstecs-wan3", last).
			Distinct("token_id").Order("token_id").Limit(200).Pluck("token_id", &ids).Error; err != nil {
			return err
		}
		if len(ids) == 0 {
			break
		}
		if err := store(ids); err != nil {
			return err
		}
		last = ids[len(ids)-1]
	}
	if s.personalAll {
		for last := 0; ; {
			var ids []int
			if err := tx.Model(&Token{}).Where("id > ? AND user_id > 0 AND team_id = 0", last).
				Order("id").Limit(200).Pluck("id", &ids).Error; err != nil {
				return err
			}
			if len(ids) == 0 {
				return nil
			}
			if err := store(ids); err != nil {
				return err
			}
			last = ids[len(ids)-1]
		}
	}
	for ids := range slices.Chunk(s.ids, 200) {
		var personal []int
		if err := tx.Model(&Token{}).Where("id IN ? AND user_id > 0 AND team_id = 0", ids).
			Pluck("id", &personal).Error; err != nil {
			return err
		}
		if len(personal) > 0 {
			if err := store(personal); err != nil {
				return err
			}
		}
	}
	return nil
}

func InitReviewTokenQuota() error {
	s, err := configuredReviewScope()
	if err != nil {
		return err
	}
	err = DB.Transaction(func(tx *gorm.DB) error {
		var active ReviewTokenPolicy
		if err := lockForUpdate(tx).Where("id = ?", 1).Find(&active).Error; err != nil {
			return err
		}
		if active.ID == 0 && !s.enabled {
			var prior ReviewTokenEnrollment
			var receipt TaskSubmitReview
			if err := tx.Limit(1).Find(&prior).Error; err != nil {
				return err
			}
			if err := tx.Select("id").Where("plugin_key = ?", "vstecs-wan3").Limit(1).Find(&receipt).Error; err != nil {
				return err
			}
			if prior.TokenID == 0 && receipt.ID == 0 {
				// No feature use on this installation. No policy write.
				s.policy = ReviewTokenPolicy{}
				return nil
			}
		}
		if active != s.policy {
			if !common.IsMasterNode || active.Generation >= s.policy.Generation {
				return errReviewPolicyChanged
			}
			if active.ID == 0 {
				if err := tx.Create(&s.policy).Error; err != nil {
					return err
				}
			} else {
				if err := reviewChanged(tx.Model(&ReviewTokenPolicy{}).
					Where("id = 1 AND generation = ?", active.Generation).
					Updates(map[string]any{"generation": s.policy.Generation, "config_hash": s.policy.ConfigHash}), errReviewPolicyChanged); err != nil {
					return err
				}
			}
			if err := s.enrollExisting(tx); err != nil {
				return err
			}
		}
		for ids := range slices.Chunk(s.ids, 200) {
			var n int64
			if err := tx.Model(&ReviewTokenEnrollment{}).Where("token_id IN ?", ids).Count(&n).Error; err != nil {
				return err
			}
			if n != int64(len(ids)) {
				return errReviewPolicyChanged
			}
		}
		if s.personalAll {
			var missing int
			registered := tx.Model(&ReviewTokenEnrollment{}).Select("token_id").Where("token_id = tokens.id")
			if err := tx.Model(&Token{}).Select("id").Where("user_id > 0 AND team_id = 0").
				Where("NOT EXISTS (?)", registered).Limit(1).Find(&missing).Error; err != nil {
				return err
			}
			if missing > 0 {
				return errReviewPolicyChanged
			}
		}
		return nil
	})
	if err != nil {
		return err
	}
	reviewScope = s
	return nil
}

func VerifyReviewTokenPolicy(tx *gorm.DB) error {
	_, err := ReviewTokenQuotaTx(tx, 0)
	return err
}

// Resolve the policy and the Key's durable mode in a single statement.
// A missing or stale generation is an error, never a Redis fallback.
func ReviewTokenQuotaTx(tx *gorm.DB, id int) (bool, error) {
	if reviewScope == nil {
		// Isolated legacy stores without the application bootstrap cannot
		// opt into the guarded path.
		if os.Getenv("VSTECS_WAN3_SUBMIT_REVIEW") == "true" {
			return false, errReviewPolicyChanged
		}
		return false, nil
	}
	var current struct {
		ReviewTokenPolicy
		TokenID int
	}
	if err := tx.Model(&ReviewTokenPolicy{}).
		Select("review_token_policies.*, COALESCE(e.token_id, 0) AS token_id").
		Joins("LEFT JOIN review_token_enrollments AS e ON e.token_id = ?", id).
		Where("review_token_policies.id = ?", 1).Find(&current).Error; err != nil {
		return false, err
	}
	if current.ReviewTokenPolicy != reviewScope.policy {
		return false, errReviewPolicyChanged
	}
	if current.TokenID != 0 {
		return true, nil
	}
	_, listed := slices.BinarySearch(reviewScope.ids, id)
	if id > 0 && listed {
		return false, errReviewPolicyChanged
	}
	if id > 0 && reviewScope.personalAll {
		// Only a live, explicitly team-scoped Key may still be on Redis.
		// A missing row or NULL team_id must never authorize an old hash.
		var team int64
		if err := tx.Model(&Token{}).Where("id = ? AND team_id > 0", id).Count(&team).Error; err != nil {
			return false, err
		}
		if team != 1 {
			return false, errReviewPolicyChanged
		}
	}
	return false, nil
}

// A worker can have an earlier routing snapshot when a batch finally
// reaches SQL. Fence the actual write as well as the admission check.
func legacyTokenWrite(db *gorm.DB, tokenID int) *gorm.DB {
	if reviewScope == nil {
		return db
	}
	registry := db.Session(&gorm.Session{NewDB: true})
	registered := registry.Model(&ReviewTokenEnrollment{}).Select("1").Where("token_id = ?", tokenID)
	return db.Where("NOT EXISTS (?)", registered)
}

func requireReviewTokenTx(tx *gorm.DB, id int) error {
	if reviewScope == nil || !reviewScope.enabled {
		return ErrTaskReviewScope
	}
	if _, listed := slices.BinarySearch(reviewScope.ids, id); !reviewScope.personalAll && !listed {
		return ErrTaskReviewScope
	}
	enrolled, err := ReviewTokenQuotaTx(tx, id)
	if err != nil {
		return err
	}
	if !enrolled {
		return ErrTaskReviewScope
	}
	return nil
}
