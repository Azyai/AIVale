// Package dataset adapts bounded dataset operations to the existing main SQL
// database and workspace facts. It performs no filesystem or network imports.
package dataset

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/service/agent"
	application "github.com/QuantumNous/new-api/service/dataset"
	agenttypes "github.com/QuantumNous/new-api/types/agent"
	"gorm.io/gorm"
	"net/http"
	"strconv"
	"strings"
	"time"
)

type Repository struct {
	DB          *gorm.DB
	Identity    model.AuthSessionIdentity
	WorkspaceID int64
}

func (s Repository) List(ctx context.Context, query string, page int64, pageSize int) (*application.Page[application.Dataset], error) {
	access, err := agent.AuthorizeWorkspace(ctx, s.DB, s.Identity, s.WorkspaceID, agent.WorkspaceRead)
	if err != nil {
		return nil, err
	}
	var records []model.Dataset
	if err := s.DB.WithContext(ctx).Where("workspace_id = ? AND team_id = ?", s.WorkspaceID, access.Scope.TeamID).Order("updated_at DESC, id DESC").Find(&records).Error; err != nil {
		return nil, err
	}
	items := make([]application.Dataset, 0, len(records))
	query = strings.TrimSpace(query)
	for _, record := range records {
		if query == "" || strings.Contains(record.Name, query) || strings.Contains(record.Description, query) {
			items = append(items, datasetDTO(record))
		}
	}
	total := int64(len(items))
	start := min((page-1)*int64(pageSize), total)
	end := min(start+int64(pageSize), total)
	return &application.Page[application.Dataset]{Items: items[start:end], Total: total, Page: page, PageSize: pageSize}, nil
}

func (s Repository) Detail(ctx context.Context, id int64) (*application.Dataset, error) {
	access, err := agent.AuthorizeWorkspace(ctx, s.DB, s.Identity, s.WorkspaceID, agent.WorkspaceRead)
	if err != nil {
		return nil, err
	}
	var record model.Dataset
	if err := s.DB.WithContext(ctx).Where("id = ? AND workspace_id = ? AND team_id = ?", id, s.WorkspaceID, access.Scope.TeamID).Take(&record).Error; err != nil {
		return nil, err
	}
	result := datasetDTO(record)
	return &result, nil
}

func (s Repository) Create(ctx context.Context, input application.Metadata, key string) (*application.Dataset, error) {
	requestHash, err := digestJSON([]any{"create", s.WorkspaceID, input})
	if err != nil {
		return nil, err
	}
	var result application.Dataset
	err = s.write(ctx, func(tx *gorm.DB, facts *model.AgentWorkspaceWriteFacts) error {
		receipt, err := s.receipt(tx, key, requestHash)
		if err != nil {
			return err
		}
		if receipt != nil {
			var current model.Dataset
			if err := tx.Where("id = ? AND workspace_id = ?", receipt.DatasetID, s.WorkspaceID).Take(&current).Error; err != nil {
				return err
			}
			return common.UnmarshalJsonStr(receipt.ResponseJSON, &result)
		}
		var count int64
		if err := tx.Model(&model.Dataset{}).Where("workspace_id = ?", s.WorkspaceID).Count(&count).Error; err != nil {
			return err
		}
		if count >= application.MaxDatasets {
			return application.NewError(409, "DS_LIMIT_EXCEEDED", "A workspace may contain at most 100 datasets")
		}
		now := time.Now().UnixMilli()
		record := model.Dataset{TeamID: facts.TeamID, WorkspaceID: s.WorkspaceID, Name: input.Name, Description: input.Description, Purpose: input.Purpose, Revision: 1, CreatedBy: facts.UserID, CreatedAt: now, UpdatedAt: now}
		if err := tx.Create(&record).Error; err != nil {
			return err
		}
		result = datasetDTO(record)
		return s.saveReceipt(tx, key, requestHash, record.ID, 0, result)
	})
	return &result, err
}

func (s Repository) Update(ctx context.Context, id, expectedRevision int64, input application.Metadata) (*application.Dataset, error) {
	var result application.Dataset
	err := s.write(ctx, func(tx *gorm.DB, facts *model.AgentWorkspaceWriteFacts) error {
		record, err := s.current(tx, id, expectedRevision)
		if err != nil {
			return err
		}
		record.Name, record.Description, record.Purpose = input.Name, input.Description, input.Purpose
		record.Revision++
		record.UpdatedAt = max(time.Now().UnixMilli(), record.UpdatedAt)
		update := tx.Model(&model.Dataset{}).Where("id = ? AND workspace_id = ? AND revision = ?", id, s.WorkspaceID, expectedRevision).
			Updates(map[string]any{"name": record.Name, "description": record.Description, "purpose": record.Purpose, "revision": record.Revision, "updated_at": record.UpdatedAt})
		if update.Error != nil {
			return update.Error
		}
		if update.RowsAffected != 1 {
			return application.NewError(409, "DS_REVISION_CONFLICT", "The dataset changed; refresh before trying again")
		}
		result = datasetDTO(*record)
		return s.recordMutation(tx, "dataset.update", id, record.Revision)
	})
	return &result, err
}

// Delete permanently removes source content and immutable versions together.
// There are currently no retrieval/run references to dataset versions. Any
// future consumer must add a reference check before this transaction can delete.
func (s Repository) Delete(ctx context.Context, id, expectedRevision int64) error {
	return s.write(ctx, func(tx *gorm.DB, facts *model.AgentWorkspaceWriteFacts) error {
		if _, err := s.current(tx, id, expectedRevision); err != nil {
			return err
		}
		if err := tx.Where("dataset_id = ? AND workspace_id = ?", id, s.WorkspaceID).Delete(&model.DatasetFile{}).Error; err != nil {
			return err
		}
		if err := tx.Where("dataset_id = ? AND workspace_id = ?", id, s.WorkspaceID).Delete(&model.DatasetVersion{}).Error; err != nil {
			return err
		}
		deleted := tx.Where("id = ? AND workspace_id = ? AND revision = ?", id, s.WorkspaceID, expectedRevision).Delete(&model.Dataset{})
		if deleted.Error != nil {
			return deleted.Error
		}
		if deleted.RowsAffected != 1 {
			return application.NewError(409, "DS_REVISION_CONFLICT", "The dataset changed; refresh before trying again")
		}
		return s.recordMutation(tx, "dataset.delete", id, expectedRevision+1)
	})
}

func (s Repository) Versions(ctx context.Context, id int64) (*application.Page[application.Version], error) {
	if _, err := s.Detail(ctx, id); err != nil {
		return nil, err
	}
	var records []model.DatasetVersion
	if err := s.DB.WithContext(ctx).Where("dataset_id = ? AND workspace_id = ?", id, s.WorkspaceID).Order("version DESC").Find(&records).Error; err != nil {
		return nil, err
	}
	items := make([]application.Version, 0, len(records))
	for _, record := range records {
		item, err := versionDTO(record, false)
		if err != nil {
			return nil, err
		}
		items = append(items, item)
	}
	return &application.Page[application.Version]{Items: items, Total: int64(len(items)), Page: 1, PageSize: application.MaxVersions}, nil
}

func (s Repository) Version(ctx context.Context, id, versionID int64, download bool) (*application.Version, string, error) {
	if _, err := s.Detail(ctx, id); err != nil {
		return nil, "", err
	}
	var record model.DatasetVersion
	if err := s.DB.WithContext(ctx).Where("id = ? AND dataset_id = ? AND workspace_id = ?", versionID, id, s.WorkspaceID).Take(&record).Error; err != nil {
		return nil, "", err
	}
	result, err := versionDTO(record, true)
	if err != nil {
		return nil, "", err
	}
	if !download {
		return &result, "", nil
	}
	var file model.DatasetFile
	if err := s.DB.WithContext(ctx).Where("version_id = ? AND dataset_id = ? AND workspace_id = ?", versionID, id, s.WorkspaceID).Take(&file).Error; err != nil {
		return nil, "", err
	}
	return &result, file.Content, nil
}

func (s Repository) Upload(ctx context.Context, id, expectedRevision int64, file *application.ParsedFile, key string) (*application.UploadResult, error) {
	if file == nil || file.SizeBytes <= 0 || file.SizeBytes > application.MaxFileBytes {
		return nil, application.NewError(400, "DS_INVALID_FILE", "A valid parsed text file is required")
	}
	requestHash, err := digestJSON([]any{"upload", s.WorkspaceID, id, expectedRevision, file.Filename, file.SHA256})
	if err != nil {
		return nil, err
	}
	columns, err := common.Marshal(file.Columns)
	if err != nil {
		return nil, err
	}
	preview, err := common.Marshal(file.Preview)
	if err != nil {
		return nil, err
	}
	var result application.UploadResult
	err = s.write(ctx, func(tx *gorm.DB, facts *model.AgentWorkspaceWriteFacts) error {
		receipt, err := s.receipt(tx, key, requestHash)
		if err != nil {
			return err
		}
		if receipt != nil {
			var existing model.DatasetVersion
			if err := tx.Where("id = ? AND dataset_id = ? AND workspace_id = ?", receipt.VersionID, id, s.WorkspaceID).Take(&existing).Error; err != nil {
				return err
			}
			return common.UnmarshalJsonStr(receipt.ResponseJSON, &result)
		}
		record, err := s.current(tx, id, expectedRevision)
		if err != nil {
			return err
		}
		if record.VersionCount >= application.MaxVersions {
			return application.NewError(409, "DS_LIMIT_EXCEEDED", "A dataset may contain at most 20 immutable versions")
		}
		var usage struct{ Total int64 }
		if err := tx.Model(&model.Dataset{}).Select("COALESCE(SUM(total_bytes), 0) AS total").Where("workspace_id = ?", s.WorkspaceID).Scan(&usage).Error; err != nil {
			return err
		}
		if usage.Total > application.MaxWorkspaceBytes-file.SizeBytes {
			return application.NewError(409, "DS_LIMIT_EXCEEDED", "Workspace dataset storage is limited to 100 MiB")
		}
		now := time.Now().UnixMilli()
		version := model.DatasetVersion{TeamID: facts.TeamID, WorkspaceID: s.WorkspaceID, DatasetID: id, Version: record.VersionCount + 1, Filename: file.Filename, Format: file.Format, SizeBytes: file.SizeBytes, RowCount: file.RowCount, ColumnsJSON: string(columns), PreviewJSON: string(preview), SHA256: file.SHA256, CreatedBy: facts.UserID, CreatedAt: now}
		if err := tx.Create(&version).Error; err != nil {
			return err
		}
		if err := tx.Create(&model.DatasetFile{WorkspaceID: s.WorkspaceID, DatasetID: id, VersionID: version.ID, Content: file.Content}).Error; err != nil {
			return err
		}
		record.Revision++
		record.VersionCount++
		record.LatestVersionID = version.ID
		record.TotalBytes += file.SizeBytes
		record.UpdatedAt = max(now, record.UpdatedAt)
		update := tx.Model(&model.Dataset{}).Where("id = ? AND workspace_id = ? AND revision = ?", id, s.WorkspaceID, expectedRevision).
			Updates(map[string]any{"revision": record.Revision, "latest_version_id": version.ID, "version_count": record.VersionCount, "total_bytes": record.TotalBytes, "updated_at": record.UpdatedAt})
		if update.Error != nil {
			return update.Error
		}
		if update.RowsAffected != 1 {
			return application.NewError(409, "DS_REVISION_CONFLICT", "The dataset changed; refresh before trying again")
		}
		result.Dataset = datasetDTO(*record)
		result.Version, err = versionDTO(version, false)
		if err != nil {
			return err
		}
		return s.saveReceipt(tx, key, requestHash, id, version.ID, result)
	})
	return &result, err
}

func (s Repository) write(ctx context.Context, apply func(*gorm.DB, *model.AgentWorkspaceWriteFacts) error) error {
	if _, err := agent.AuthorizeWorkspace(ctx, s.DB, s.Identity, s.WorkspaceID, agent.AgentWrite); err != nil {
		return err
	}
	err := model.WithAgentWorkspaceWriteFacts(s.DB.WithContext(ctx), s.Identity, s.WorkspaceID, func(tx *gorm.DB, facts *model.AgentWorkspaceWriteFacts) error {
		if err := agent.AuthorizeLockedAgentDraft(facts); err != nil {
			return err
		}
		return apply(tx, facts)
	})
	if errors.Is(err, model.ErrUserSessionInactive) {
		return agenttypes.NewError(agenttypes.AuthRequired, nil)
	}
	return err
}

func (s Repository) current(tx *gorm.DB, id, revision int64) (*model.Dataset, error) {
	var record model.Dataset
	if err := tx.Where("id = ? AND workspace_id = ?", id, s.WorkspaceID).Take(&record).Error; err != nil {
		return nil, err
	}
	if revision <= 0 || record.Revision != revision || record.Revision >= agenttypes.MaxSafeInteger {
		return nil, application.NewError(409, "DS_REVISION_CONFLICT", "The dataset changed; refresh before trying again")
	}
	return &record, nil
}

func datasetDTO(record model.Dataset) application.Dataset {
	var latest *string
	if record.LatestVersionID > 0 {
		value := strconv.FormatInt(record.LatestVersionID, 10)
		latest = &value
	}
	return application.Dataset{ID: strconv.FormatInt(record.ID, 10), WorkspaceID: strconv.FormatInt(record.WorkspaceID, 10), Metadata: application.Metadata{Name: record.Name, Description: record.Description, Purpose: record.Purpose}, Revision: record.Revision, LatestVersionID: latest, VersionCount: record.VersionCount, TotalBytes: record.TotalBytes, CreatedAt: record.CreatedAt, UpdatedAt: record.UpdatedAt}
}

func versionDTO(record model.DatasetVersion, preview bool) (application.Version, error) {
	result := application.Version{ID: strconv.FormatInt(record.ID, 10), DatasetID: strconv.FormatInt(record.DatasetID, 10), Version: record.Version, Filename: record.Filename, Format: record.Format, SizeBytes: record.SizeBytes, RowCount: record.RowCount, SHA256: record.SHA256, CreatedAt: record.CreatedAt}
	if err := common.UnmarshalJsonStr(record.ColumnsJSON, &result.Columns); err != nil {
		return application.Version{}, err
	}
	if preview {
		if err := common.UnmarshalJsonStr(record.PreviewJSON, &result.Preview); err != nil {
			return application.Version{}, err
		}
	}
	return result, nil
}

func digest(value string) string {
	hash := sha256.Sum256([]byte(value))
	return hex.EncodeToString(hash[:])
}
func digestJSON(value any) (string, error) {
	encoded, err := common.Marshal(value)
	if err != nil {
		return "", err
	}
	return digest(string(encoded)), nil
}

func (s Repository) receipt(tx *gorm.DB, key, requestHash string) (*model.DatasetReceipt, error) {
	if len(key) < 16 || len(key) > 128 {
		return nil, agenttypes.NewInvalidArgument("idempotency_key", "An idempotency key is required")
	}
	for _, character := range []byte(key) {
		if character < 0x21 || character > 0x7e {
			return nil, agenttypes.NewInvalidArgument("idempotency_key", "Idempotency key must contain visible ASCII")
		}
	}
	var record model.DatasetReceipt
	err := tx.Where("workspace_id = ? AND actor_id = ? AND key_hash = ?", s.WorkspaceID, s.Identity.UserID, digest("request:"+key)).Take(&record).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	if record.RequestHash != requestHash {
		return nil, application.NewError(http.StatusConflict, "DS_IDEMPOTENCY_CONFLICT", "This idempotency key was used for another request")
	}
	return &record, nil
}

func (s Repository) saveReceipt(tx *gorm.DB, key, requestHash string, datasetID, versionID int64, response any) error {
	encoded, err := common.Marshal(response)
	if err != nil {
		return err
	}
	operation := "dataset.create"
	if versionID > 0 {
		operation = "dataset.upload"
	}
	return tx.Create(&model.DatasetReceipt{WorkspaceID: s.WorkspaceID, ActorID: int64(s.Identity.UserID), KeyHash: digest("request:" + key), RequestHash: requestHash, Operation: operation, DatasetID: datasetID, VersionID: versionID, ResponseJSON: string(encoded), CreatedAt: time.Now().UnixMilli()}).Error
}

// recordMutation persists non-secret audit references in the same transaction.
// The audit key domain cannot collide with any client-supplied idempotency key.
func (s Repository) recordMutation(tx *gorm.DB, operation string, id, revision int64) error {
	now := time.Now().UnixMilli()
	encoded, err := common.Marshal(map[string]any{"operation": operation, "workspace_id": strconv.FormatInt(s.WorkspaceID, 10), "dataset_id": strconv.FormatInt(id, 10), "actor_id": strconv.Itoa(s.Identity.UserID), "revision": revision, "timestamp": now})
	if err != nil {
		return err
	}
	return tx.Create(&model.DatasetReceipt{WorkspaceID: s.WorkspaceID, ActorID: int64(s.Identity.UserID), KeyHash: digest("audit:" + operation + ":" + strconv.FormatInt(id, 10) + ":" + strconv.FormatInt(revision, 10)), RequestHash: digest(string(encoded)), Operation: operation, DatasetID: id, ResponseJSON: string(encoded), CreatedAt: now}).Error
}
