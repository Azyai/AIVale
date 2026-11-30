package vectorstore

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"math"
	"strconv"
	"strings"
	"unicode/utf8"
)

type Scope struct {
	WorkspaceID, KnowledgeBaseID int64
	Namespace                    string
}

// Only fixed-size hex digests and decimal integers are ever interpolated into
// filter expressions. The namespace identifies the deployment and embedding space.
func (s Scope) key() (string, error) {
	if s.WorkspaceID < 1 || s.KnowledgeBaseID < 1 || strings.TrimSpace(s.Namespace) == "" || !utf8.ValidString(s.Namespace) || len(s.Namespace) > 4096 {
		return "", errors.New("invalid knowledge index scope")
	}
	sum := sha256.Sum256([]byte(fmt.Sprintf("%d/%d/%s", s.WorkspaceID, s.KnowledgeBaseID, s.Namespace)))
	return hex.EncodeToString(sum[:]), nil
}

type Record struct {
	ChunkID, DocumentID int64
	ContentHash         string
	Vector              []float32
}

type Hit struct {
	ChunkID     int64   `json:"chunk_id"`
	DocumentID  int64   `json:"document_id"`
	ContentHash string  `json:"content_hash"`
	Score       float64 `json:"distance"`
}

func validHash(hash string) bool {
	if len(hash) != 64 {
		return false
	}
	for _, ch := range hash {
		if !(ch >= '0' && ch <= '9' || ch >= 'a' && ch <= 'f') {
			return false
		}
	}
	return true
}

func (m *Milvus) Upsert(ctx context.Context, scope Scope, records []Record) error {
	key, err := scope.key()
	if err != nil {
		return err
	}
	if len(records) == 0 || len(records) > 64 {
		return errors.New("invalid Milvus upsert batch size")
	}
	rows := make([]map[string]any, 0, len(records))
	seen := make(map[int64]bool, len(records))
	for _, record := range records {
		if record.ChunkID < 1 || record.DocumentID < 1 || !validHash(record.ContentHash) || !validVector(record.Vector, m.config.Dimension) || seen[record.ChunkID] {
			return errors.New("invalid knowledge vector record")
		}
		seen[record.ChunkID] = true
		id := sha256.Sum256([]byte(key + "/" + strconv.FormatInt(record.ChunkID, 10)))
		rows = append(rows, map[string]any{"id": hex.EncodeToString(id[:]), "scope_id": key, "chunk_id": record.ChunkID, "document_id": record.DocumentID, "content_hash": record.ContentHash, "embedding": record.Vector})
	}
	var result struct{ UpsertCount int }
	if err := m.call(ctx, "entities/upsert", map[string]any{"data": rows}, &result); err != nil {
		return err
	}
	if result.UpsertCount != len(records) {
		return errors.New("Milvus upsert count mismatch")
	}
	return nil
}

// scopedFilter supports search, exact existence checks, and removal. An empty
// non-nil ID list is handled by callers without dispatching an operation.
func scopedFilter(scope Scope, documentID int64, chunkIDs []int64) (string, string, error) {
	key, err := scope.key()
	if err != nil {
		return "", "", err
	}
	if documentID < 0 || len(chunkIDs) > 256 {
		return "", "", errors.New("invalid knowledge index selection")
	}
	filter := "scope_id == \"" + key + "\""
	if documentID > 0 {
		filter += " and document_id == " + strconv.FormatInt(documentID, 10)
	}
	if chunkIDs != nil {
		ids := make([]string, len(chunkIDs))
		for i, id := range chunkIDs {
			if id < 1 {
				return "", "", errors.New("invalid knowledge chunk ID")
			}
			ids[i] = strconv.FormatInt(id, 10)
		}
		filter += " and chunk_id in [" + strings.Join(ids, ",") + "]"
	}
	return key, filter, nil
}

func (m *Milvus) Search(ctx context.Context, scope Scope, vector []float32, limit int) ([]Hit, error) {
	key, filter, err := scopedFilter(scope, 0, nil)
	if err != nil {
		return nil, err
	}
	if limit < 1 || limit > 128 || !validVector(vector, m.config.Dimension) {
		return nil, errors.New("invalid knowledge vector query")
	}
	return m.hits(ctx, "entities/search", map[string]any{"data": [][]float32{vector}, "annsField": "embedding", "filter": filter, "limit": limit}, key, limit, nil)
}

func (m *Milvus) Existing(ctx context.Context, scope Scope, ids []int64) ([]Hit, error) {
	key, filter, err := scopedFilter(scope, 0, ids)
	if err != nil {
		return nil, err
	}
	if len(ids) == 0 {
		return []Hit{}, nil
	}
	allowed := make(map[int64]bool, len(ids))
	for _, id := range ids {
		allowed[id] = true
	}
	return m.hits(ctx, "entities/query", map[string]any{"filter": filter, "limit": len(ids)}, key, len(ids), allowed)
}

func (m *Milvus) hits(ctx context.Context, path string, payload map[string]any, key string, limit int, allowed map[int64]bool) ([]Hit, error) {
	payload["outputFields"] = []string{"scope_id", "chunk_id", "document_id", "content_hash"}
	payload["consistencyLevel"] = "Strong"
	var rows []struct {
		Hit
		ScopeID string `json:"scope_id"`
	}
	if err := m.call(ctx, path, payload, &rows); err != nil {
		return nil, err
	}
	if len(rows) > limit {
		return nil, errors.New("invalid Milvus hit count")
	}
	hits := make([]Hit, 0, len(rows))
	seen := make(map[int64]bool, len(rows))
	for _, row := range rows {
		if row.ScopeID != key || row.ChunkID < 1 || row.DocumentID < 1 || !validHash(row.ContentHash) || math.IsNaN(row.Score) || math.IsInf(row.Score, 0) || seen[row.ChunkID] || allowed != nil && !allowed[row.ChunkID] {
			return nil, errors.New("invalid or out-of-scope Milvus hit")
		}
		seen[row.ChunkID] = true
		hits = append(hits, row.Hit)
	}
	return hits, nil
}

// Delete removes exactly the supplied IDs. A nil ID list selects the scoped
// document, or the entire scoped knowledge base when documentID is zero.
func (m *Milvus) Delete(ctx context.Context, scope Scope, documentID int64, ids []int64) error {
	_, filter, err := scopedFilter(scope, documentID, ids)
	if err != nil {
		return err
	}
	if ids != nil && len(ids) == 0 {
		return nil
	}
	return m.call(ctx, "entities/delete", map[string]any{"filter": filter}, nil)
}
