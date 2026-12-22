package model

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"regexp"
	"time"

	"github.com/QuantumNous/new-api/common"
	"gorm.io/gorm"
	"gorm.io/gorm/logger"
)

const (
	MaxCanvasAssetBytes    = 10 << 20
	MaxCanvasDocumentBytes = 1 << 20
	maxCanvasStorageBytes  = 250 << 20
	maxCanvasAssets        = 1000
)

var (
	ErrCanvasConflict = errors.New("canvas changed on another device")
	ErrCanvasInvalid  = errors.New("invalid canvas document")
	ErrCanvasMissing  = errors.New("missing canvas asset")
	ErrCanvasFull     = errors.New("canvas storage limit reached")
	canvasDigest      = regexp.MustCompile("^[0-9a-f]{64}$")
)

// A document and its images belong to one account. Keys are not shared even
// when two accounts upload identical bytes.
type CanvasDocument struct {
	UserID   int      `gorm:"primaryKey;autoIncrement:false" json:"-"`
	Revision int64    `gorm:"not null" json:"-"`
	Document LongText `gorm:"not null" json:"-"`
}

type CanvasAsset struct {
	UserID    int    `gorm:"primaryKey;autoIncrement:false" json:"-"`
	Digest    string `gorm:"primaryKey;size:64" json:"-"`
	MediaType string `gorm:"size:16;not null" json:"-"`
	ByteSize  int64  `gorm:"not null" json:"-"`
	// Uploaded but not yet saved. Zero means referenced by the current document.
	PendingUntil int64  `gorm:"not null" json:"-"`
	Content      []byte `gorm:"not null" json:"-"`
}

func canvasDB(ctx context.Context) *gorm.DB {
	// Keep private prompts and image data out of query logs, including on errors.
	return DB.Session(&gorm.Session{Context: ctx, Logger: logger.Discard})
}

func GetCanvas(ctx context.Context, identity AuthSessionIdentity) (CanvasDocument, error) {
	db := canvasDB(ctx)
	if err := CheckAgentResourceSession(db, identity); err != nil {
		return CanvasDocument{}, err
	}
	var doc CanvasDocument
	err := db.Where("user_id = ?", identity.UserID).Find(&doc).Error
	return doc, err
}

func GetCanvasAsset(ctx context.Context, identity AuthSessionIdentity, id string) (CanvasAsset, error) {
	if !canvasDigest.MatchString(id) {
		return CanvasAsset{}, gorm.ErrRecordNotFound
	}
	db := canvasDB(ctx)
	if err := CheckAgentResourceSession(db, identity); err != nil {
		return CanvasAsset{}, err
	}
	var asset CanvasAsset
	err := db.Select("media_type", "content").Where("user_id = ? AND digest = ?", identity.UserID, id).Take(&asset).Error
	return asset, err
}

// The same owner lock serializes uploads and saves, including the first save.
// No workspace membership, administrative role or client field selects an owner.
func withCanvasWrite(ctx context.Context, identity AuthSessionIdentity, apply func(*gorm.DB) error) error {
	return withAgentWorkspaceWriteTransaction(canvasDB(ctx), identity, func(tx *gorm.DB) error {
		if _, err := lockAgentWorkspaceWriteActor(tx, identity); err != nil {
			return err
		}
		now := time.Now().Unix()
		if err := tx.Where("user_id = ? AND pending_until > 0 AND pending_until <= ?", identity.UserID, now).Delete(&CanvasAsset{}).Error; err != nil {
			return err
		}
		return apply(tx)
	})
}

func StoreCanvasAsset(ctx context.Context, identity AuthSessionIdentity, mediaType string, data []byte) (string, error) {
	if len(data) == 0 || len(data) > MaxCanvasAssetBytes {
		return "", ErrCanvasInvalid
	}
	sum := sha256.Sum256(data)
	id := hex.EncodeToString(sum[:])
	err := withCanvasWrite(ctx, identity, func(tx *gorm.DB) error {
		pending := time.Now().Add(24 * time.Hour).Unix()
		var rows []CanvasAsset
		if err := tx.Select("digest", "byte_size", "pending_until").Where("user_id = ?", identity.UserID).Find(&rows).Error; err != nil {
			return err
		}
		total := int64(len(data))
		for _, row := range rows {
			if row.Digest == id {
				if row.PendingUntil == 0 {
					return nil
				}
				return tx.Model(&CanvasAsset{}).Where("user_id = ? AND digest = ?", identity.UserID, id).Update("pending_until", pending).Error
			}
			total += row.ByteSize
		}
		if total > maxCanvasStorageBytes || len(rows) >= maxCanvasAssets {
			return ErrCanvasFull
		}
		return tx.Create(&CanvasAsset{UserID: identity.UserID, Digest: id, MediaType: mediaType, Content: data, ByteSize: int64(len(data)), PendingUntil: pending}).Error
	})
	return id, err
}

func SaveCanvas(ctx context.Context, identity AuthSessionIdentity, revision int64, document common.RawMessage) error {
	if revision < 0 || revision >= 1<<53-1 || len(document) > MaxCanvasDocumentBytes {
		return ErrCanvasInvalid
	}
	var fields map[string]common.RawMessage
	var ids []string
	if common.Unmarshal(document, &fields) != nil || common.Unmarshal(fields["assets"], &ids) != nil || ids == nil || len(ids) > maxCanvasAssets {
		return ErrCanvasInvalid
	}
	seen := make(map[string]bool, len(ids))
	for _, id := range ids {
		if !canvasDigest.MatchString(id) || seen[id] {
			return ErrCanvasInvalid
		}
		seen[id] = true
	}
	return withCanvasWrite(ctx, identity, func(tx *gorm.DB) error {
		var current CanvasDocument
		if err := tx.Select("revision").Where("user_id = ?", identity.UserID).Find(&current).Error; err != nil {
			return err
		}
		if current.Revision != revision {
			return ErrCanvasConflict
		}
		// Only the manifest owns images. Reclaim removed references in this
		// transaction, preserving uploads still in flight in another tab.
		if len(ids) > 0 {
			var count int64
			match := tx.Model(&CanvasAsset{}).Where("user_id = ? AND digest IN ?", identity.UserID, ids).Session(&gorm.Session{})
			if err := match.Count(&count).Error; err != nil {
				return err
			}
			if count != int64(len(ids)) {
				return ErrCanvasMissing
			}
			if err := match.Where("pending_until > 0").Update("pending_until", 0).Error; err != nil {
				return err
			}
		}
		removed := tx.Where("user_id = ? AND pending_until = 0", identity.UserID)
		if len(ids) > 0 {
			removed = removed.Where("digest NOT IN ?", ids)
		}
		if err := removed.Delete(&CanvasAsset{}).Error; err != nil {
			return err
		}
		if revision == 0 {
			return tx.Create(&CanvasDocument{UserID: identity.UserID, Revision: 1, Document: LongText(document)}).Error
		}
		result := tx.Model(&CanvasDocument{}).Where("user_id = ? AND revision = ?", identity.UserID, revision).
			Updates(map[string]any{"revision": revision + 1, "document": string(document)})
		if result.Error != nil {
			return result.Error
		}
		if result.RowsAffected != 1 {
			return ErrCanvasConflict
		}
		return nil
	})
}
