// Package dataset implements bounded, versioned text assets independently of
// Agent execution, SQL, HTTP, model calls, credentials and billing.
package dataset

import (
	"context"
	agenttypes "github.com/QuantumNous/new-api/types/agent"
	"slices"
	"strings"
	"unicode"
	"unicode/utf8"
)

const MaxDatasets = 100
const MaxVersions = 20
const MaxWorkspaceBytes int64 = 100 << 20

type Error struct {
	Status  int
	Code    string
	Message string
}

func (e *Error) Error() string { return e.Code }
func NewError(status int, code, message string) error {
	return &Error{Status: status, Code: code, Message: message}
}

type Metadata struct {
	Name        string `json:"name"`
	Description string `json:"description"`
	Purpose     string `json:"purpose"`
}
type Dataset struct {
	ID          string `json:"id"`
	WorkspaceID string `json:"workspace_id"`
	Metadata
	Revision        int64   `json:"revision"`
	LatestVersionID *string `json:"latest_version_id"`
	VersionCount    int64   `json:"version_count"`
	TotalBytes      int64   `json:"total_bytes"`
	CreatedAt       int64   `json:"created_at"`
	UpdatedAt       int64   `json:"updated_at"`
}
type Version struct {
	ID        string     `json:"id"`
	DatasetID string     `json:"dataset_id"`
	Version   int64      `json:"version"`
	Filename  string     `json:"filename"`
	Format    string     `json:"format"`
	SizeBytes int64      `json:"size_bytes"`
	RowCount  int64      `json:"row_count"`
	Columns   []string   `json:"columns"`
	SHA256    string     `json:"sha256"`
	CreatedAt int64      `json:"created_at"`
	Preview   [][]string `json:"preview,omitempty"`
}
type Page[T any] struct {
	Items    []T   `json:"items"`
	Total    int64 `json:"total"`
	Page     int64 `json:"page"`
	PageSize int   `json:"page_size"`
}
type UploadResult struct {
	Dataset Dataset `json:"dataset"`
	Version Version `json:"version"`
}

// Repository keeps authorization and all content/metadata writes atomic in its
// storage adapter. Implementations must revalidate current workspace access.
type Repository interface {
	List(context.Context, string, int64, int) (*Page[Dataset], error)
	Detail(context.Context, int64) (*Dataset, error)
	Create(context.Context, Metadata, string) (*Dataset, error)
	Update(context.Context, int64, int64, Metadata) (*Dataset, error)
	Delete(context.Context, int64, int64) error
	Versions(context.Context, int64) (*Page[Version], error)
	Version(context.Context, int64, int64, bool) (*Version, string, error)
	Upload(context.Context, int64, int64, *ParsedFile, string) (*UploadResult, error)
}

type Service struct{ repository Repository }

func New(repository Repository) *Service { return &Service{repository: repository} }

func (s *Service) List(ctx context.Context, query string, page int64, pageSize int) (*Page[Dataset], error) {
	if !utf8.ValidString(query) || len(query) > 512 || utf8.RuneCountInString(query) > 128 {
		return nil, agenttypes.NewInvalidArgument("q", "Search must be at most 128 characters")
	}
	if page < 1 || page > agenttypes.MaxSafeInteger || pageSize < 1 || pageSize > 100 {
		return nil, agenttypes.NewInvalidArgument("page", "Pagination is invalid")
	}
	return s.repository.List(ctx, strings.TrimSpace(query), page, pageSize)
}
func (s *Service) Detail(ctx context.Context, id int64) (*Dataset, error) {
	return s.repository.Detail(ctx, id)
}
func (s *Service) Create(ctx context.Context, input Metadata, key string) (*Dataset, error) {
	if err := normalizeMetadata(&input); err != nil {
		return nil, err
	}
	return s.repository.Create(ctx, input, key)
}
func (s *Service) Update(ctx context.Context, id, revision int64, input Metadata) (*Dataset, error) {
	if err := normalizeMetadata(&input); err != nil {
		return nil, err
	}
	return s.repository.Update(ctx, id, revision, input)
}
func (s *Service) Delete(ctx context.Context, id, revision int64) error {
	return s.repository.Delete(ctx, id, revision)
}
func (s *Service) Versions(ctx context.Context, id int64) (*Page[Version], error) {
	return s.repository.Versions(ctx, id)
}
func (s *Service) Version(ctx context.Context, id, versionID int64, download bool) (*Version, string, error) {
	return s.repository.Version(ctx, id, versionID, download)
}
func (s *Service) Upload(ctx context.Context, id, revision int64, file *ParsedFile, key string) (*UploadResult, error) {
	return s.repository.Upload(ctx, id, revision, file, key)
}

func normalizeMetadata(input *Metadata) error {
	input.Name = strings.TrimSpace(input.Name)
	input.Description = strings.TrimSpace(input.Description)
	if !utf8.ValidString(input.Name) || utf8.RuneCountInString(input.Name) < 1 || utf8.RuneCountInString(input.Name) > 128 || len(input.Name) > 512 || strings.ContainsFunc(input.Name, unicode.IsControl) {
		return agenttypes.NewInvalidArgument("name", "Name must contain 1 to 128 characters without control characters")
	}
	if !utf8.ValidString(input.Description) || len(input.Description) > 4096 || strings.IndexByte(input.Description, 0) >= 0 {
		return agenttypes.NewInvalidArgument("description", "Description must be at most 4096 UTF-8 bytes")
	}
	if !slices.Contains([]string{"general", "evaluation", "retrieval"}, input.Purpose) {
		return agenttypes.NewInvalidArgument("purpose", "Purpose must be general, evaluation or retrieval")
	}
	return nil
}
