package application

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"strings"
	"unicode"
	"unicode/utf8"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/service/agentknowledge/retrieval"
	agenttypes "github.com/QuantumNous/new-api/types/agent"
	"gorm.io/gorm"
)

const (
	MaxFileBytes      = 5 << 20
	MaxTextBytes      = 1 << 20
	MaxDocumentChunks = 250
	MaxBaseChunks     = 1000
	MaxBaseDocuments  = 50
	MaxWorkspaceBases = 20
	AgentTopK         = 4
	AgentMaxChars     = 6000
)

type PreparedDocument struct {
	SourceDocumentID, SourceRunID, SourceRevision int64
	Name, MediaType, Content, ContentHash         string
	ByteSize                                      int
	Options                                       agenttypes.KnowledgeSplitOptions
	Chunks                                        []agenttypes.KnowledgeChunk
}

// Repository owns current-session authorization and the atomic, scoped
// persistence boundary. Extraction and lexical ranking perform no model calls.
type Repository interface {
	List(context.Context, int64) ([]agenttypes.KnowledgeBase, error)
	Get(context.Context, int64, int64) (agenttypes.KnowledgeBase, error)
	Save(context.Context, int64, int64, string, string, int64, string) (agenttypes.KnowledgeBase, error)
	Delete(context.Context, int64, int64, int64) error
	Documents(context.Context, int64, int64) ([]agenttypes.KnowledgeDocument, error)
	Document(context.Context, int64, int64, int64) (agenttypes.KnowledgeDocumentDetail, error)
	AuthorizeContent(context.Context, int64, int64) error
	Upload(context.Context, int64, int64, PreparedDocument, string) (agenttypes.KnowledgeDocumentDetail, error)
	Reprocess(context.Context, int64, int64, int64, int64, agenttypes.KnowledgeSplitOptions) (agenttypes.KnowledgeDocumentDetail, error)
	DeleteDocument(context.Context, int64, int64, int64) error
	Candidates(context.Context, int64, []int64) ([]agenttypes.KnowledgeChunk, error)
}

type Service struct {
	repo    Repository
	indexDB *gorm.DB
}

func New(repo Repository) *Service { return &Service{repo: repo} }

func NewWithIndex(repo Repository, db *gorm.DB) *Service {
	return &Service{repo: repo, indexDB: db}
}

func Digest(value string) string {
	sum := sha256.Sum256([]byte(value))
	return hex.EncodeToString(sum[:])
}

func (s *Service) List(ctx context.Context, workspaceID int64) ([]agenttypes.KnowledgeBase, error) {
	return s.repo.List(ctx, workspaceID)
}
func (s *Service) Get(ctx context.Context, workspaceID, id int64) (agenttypes.KnowledgeBase, error) {
	return s.repo.Get(ctx, workspaceID, id)
}
func (s *Service) Documents(ctx context.Context, workspaceID, id int64) ([]agenttypes.KnowledgeDocument, error) {
	return s.repo.Documents(ctx, workspaceID, id)
}
func (s *Service) Document(ctx context.Context, workspaceID, id, documentID int64) (agenttypes.KnowledgeDocumentDetail, error) {
	return s.repo.Document(ctx, workspaceID, id, documentID)
}

func (s *Service) Save(ctx context.Context, workspaceID, id int64, name, description string, revision int64, key string) (agenttypes.KnowledgeBase, error) {
	name, description = strings.TrimSpace(name), strings.TrimSpace(description)
	if !utf8.ValidString(name) || name == "" || len(name) > 256 || strings.ContainsFunc(name, unicode.IsControl) {
		return agenttypes.KnowledgeBase{}, agenttypes.NewInvalidArgument("name", "Provide a knowledge base name up to 256 UTF-8 bytes")
	}
	if !utf8.ValidString(description) || len(description) > 4000 || strings.ContainsRune(description, 0) {
		return agenttypes.KnowledgeBase{}, agenttypes.NewInvalidArgument("description", "Description must be valid text up to 4000 UTF-8 bytes")
	}
	if id > 0 && (revision <= 0 || revision > agenttypes.MaxSafeInteger) {
		return agenttypes.KnowledgeBase{}, agenttypes.NewInvalidArgument("expected_revision", "A current knowledge base revision is required")
	}
	return s.repo.Save(ctx, workspaceID, id, name, description, revision, key)
}

func (s *Service) Delete(ctx context.Context, workspaceID, id, revision int64) error {
	if revision <= 0 || revision > agenttypes.MaxSafeInteger {
		return agenttypes.NewInvalidArgument("expected_revision", "A current knowledge base revision is required")
	}
	return s.repo.Delete(ctx, workspaceID, id, revision)
}
func (s *Service) DeleteDocument(ctx context.Context, workspaceID, id, documentID int64) error {
	return s.repo.DeleteDocument(ctx, workspaceID, id, documentID)
}

func (s *Service) Prepare(ctx context.Context, workspaceID, id int64, name string, data []byte, options agenttypes.KnowledgeSplitOptions) (PreparedDocument, error) {
	if err := s.repo.AuthorizeContent(ctx, workspaceID, id); err != nil {
		return PreparedDocument{}, err
	}
	return PrepareDocument(name, data, options)
}
func (s *Service) Upload(ctx context.Context, workspaceID, id int64, doc PreparedDocument, key string) (agenttypes.KnowledgeDocumentDetail, error) {
	return s.repo.Upload(ctx, workspaceID, id, doc, key)
}
func (s *Service) Reprocess(ctx context.Context, workspaceID, id, documentID, revision int64, options agenttypes.KnowledgeSplitOptions) (agenttypes.KnowledgeDocumentDetail, error) {
	if revision <= 0 || revision > agenttypes.MaxSafeInteger {
		return agenttypes.KnowledgeDocumentDetail{}, agenttypes.NewInvalidArgument("expected_revision", "A current document revision is required")
	}
	if err := ValidateOptions(options); err != nil {
		return agenttypes.KnowledgeDocumentDetail{}, err
	}
	return s.repo.Reprocess(ctx, workspaceID, id, documentID, revision, options)
}
func (s *Service) Search(ctx context.Context, workspaceID, id int64, query string, topK int) (agenttypes.KnowledgeSearchResult, error) {
	return s.search(ctx, workspaceID, []int64{id}, query, topK, 12000)
}

// PreviewAgentRetrieval ranks the complete selection at once and returns the
// exact bounded JSON that would accompany this question in a standalone run.
func (s *Service) PreviewAgentRetrieval(ctx context.Context, workspaceID int64, refs []string, query string) (common.RawMessage, error) {
	ids, err := agenttypes.ParseKnowledgeBaseIDs(refs)
	if err != nil {
		return nil, err
	}
	result, err := s.search(ctx, workspaceID, ids, query, AgentTopK, AgentMaxChars)
	if err != nil {
		return nil, err
	}
	wire, err := EncodeRunRetrieval(result)
	return common.RawMessage(wire), err
}

func (s *Service) search(ctx context.Context, workspaceID int64, ids []int64, query string, topK, maxChars int) (agenttypes.KnowledgeSearchResult, error) {
	query = strings.TrimSpace(query)
	if query == "" || !utf8.ValidString(query) || len(query) > 2000 || topK < 1 || topK > 8 {
		return agenttypes.KnowledgeSearchResult{}, agenttypes.NewInvalidArgument("query", "Provide a query up to 2000 bytes and top_k between 1 and 8")
	}
	candidates, err := s.repo.Candidates(ctx, workspaceID, ids)
	if err != nil {
		return agenttypes.KnowledgeSearchResult{}, err
	}
	result := Retrieve(ctx, s.indexDB, workspaceID, query, candidates, topK, maxChars)
	if !retrieval.Enabled() {
		return result, nil
	}
	current, err := s.repo.Candidates(ctx, workspaceID, ids)
	if err != nil {
		return agenttypes.KnowledgeSearchResult{}, err
	}
	return CurrentRetrieval(result, query, candidates, current, topK, maxChars), nil
}

func Preview(doc PreparedDocument) agenttypes.KnowledgePreview {
	return agenttypes.KnowledgePreview{Name: doc.Name, CharacterCount: utf8.RuneCountInString(doc.Content), ChunkCount: len(doc.Chunks), ContentHash: doc.ContentHash, KnowledgeSplitOptions: doc.Options, Chunks: doc.Chunks}
}
