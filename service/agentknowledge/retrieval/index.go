package retrieval

import (
	"context"
	"crypto/sha256"
	"errors"
	"fmt"
	"sort"
	"strconv"
	"strings"
	"time"

	"github.com/QuantumNous/new-api/service/agentknowledge/vectorstore"
	agenttypes "github.com/QuantumNous/new-api/types/agent"
)

const (
	maxCandidates = 4000 // Four explicitly bound bases of at most 1000 chunks.
	lookupBatch   = 256
	embedBatch    = 16
)

var errPending = errors.New("knowledge vectors are still indexing")

type source struct {
	id, doc int64
	chunk   agenttypes.KnowledgeChunk
}

type corpus struct {
	scope vectorstore.Scope
	rows  []source
}

func (e *engine) corpora(workspaceID int64, candidates []agenttypes.KnowledgeChunk) ([]*corpus, error) {
	if workspaceID < 1 || len(candidates) > maxCandidates {
		return nil, errors.New("invalid knowledge retrieval scope")
	}
	byBase := make(map[int64]*corpus)
	seen := make(map[int64]bool, len(candidates))
	var bases []*corpus
	for _, c := range candidates {
		base, baseErr := strconv.ParseInt(c.KnowledgeBaseID, 10, 64)
		doc, docErr := strconv.ParseInt(c.DocumentID, 10, 64)
		id, idErr := strconv.ParseInt(c.ID, 10, 64)
		if baseErr != nil || docErr != nil || idErr != nil || base <= 0 || doc <= 0 || id <= 0 || seen[id] || c.ContentHash == "" {
			return nil, errors.New("invalid or duplicate knowledge chunk identity")
		}
		seen[id] = true
		b := byBase[base]
		if b == nil {
			if len(bases) == 4 {
				return nil, errors.New("too many knowledge bases")
			}
			b = &corpus{scope: vectorstore.Scope{WorkspaceID: workspaceID, KnowledgeBaseID: base, Namespace: e.namespace}}
			byBase[base] = b
			bases = append(bases, b)
		}
		b.rows = append(b.rows, source{id: id, doc: doc, chunk: c})
	}
	sort.Slice(bases, func(i, j int) bool { return bases[i].scope.KnowledgeBaseID < bases[j].scope.KnowledgeBaseID })
	return bases, nil
}

// Index checks durable vectors before encoding committed SQL chunks. A worker
// rechecks its lease and document revision just before sending each upsert.
func Index(ctx context.Context, workspaceID int64, chunks []agenttypes.KnowledgeChunk, beforeWrite func(context.Context) error) error {
	if beforeWrite == nil {
		return errors.New("knowledge index write requires a lease guard")
	}
	e, err := configured()
	if err != nil || e == nil || len(chunks) == 0 {
		return err
	}
	return e.indexChunks(ctx, workspaceID, chunks, beforeWrite)
}

func (e *engine) indexChunks(ctx context.Context, workspaceID int64, chunks []agenttypes.KnowledgeChunk, beforeWrite func(context.Context) error) error {
	bases, err := e.corpora(workspaceID, chunks)
	if err != nil {
		return err
	}
	if err := e.ensure(ctx); err != nil {
		return err
	}
	for _, b := range bases {
		if err := e.reconcile(ctx, b, beforeWrite, false); err != nil {
			return err
		}
	}
	return nil
}

func (e *engine) reconcile(ctx context.Context, b *corpus, beforeWrite func(context.Context) error, allowCache bool) error {
	lane := e.lane(b.scope)
	if err := lane.acquire(ctx); err != nil {
		return err
	}
	defer lane.release()
	h := sha256.New()
	fmt.Fprintf(h, "%d/%d/", b.scope.WorkspaceID, b.scope.KnowledgeBaseID)
	for _, r := range b.rows {
		fmt.Fprintf(h, "%d/%d/%s\n", r.id, r.doc, r.chunk.ContentHash)
	}
	snapshot := [32]byte(h.Sum(nil))
	if allowCache && lane.snapshot == snapshot && time.Since(lane.verifiedAt) < time.Minute {
		return nil
	}
	for offset := 0; offset < len(b.rows); offset += lookupBatch {
		page := b.rows[offset:min(offset+lookupBatch, len(b.rows))]
		ids := make([]int64, len(page))
		for i, row := range page {
			ids[i] = row.id
		}
		existing, err := e.index.Existing(ctx, b.scope, ids)
		if err != nil {
			return err
		}
		byID := make(map[int64]vectorstore.Hit, len(existing))
		for _, hit := range existing {
			byID[hit.ChunkID] = hit
		}
		var missing []source
		for _, row := range page {
			hit, ok := byID[row.id]
			if !ok || hit.DocumentID != row.doc || hit.ContentHash != row.chunk.ContentHash {
				missing = append(missing, row)
			}
		}
		for len(missing) > 0 {
			if beforeWrite == nil {
				return errPending
			}
			n := min(embedBatch, len(missing))
			if err := e.writeBatch(ctx, b.scope, missing[:n], beforeWrite); err != nil {
				return err
			}
			missing = missing[n:]
		}
	}
	lane.snapshot, lane.verifiedAt = snapshot, time.Now()
	return nil
}

func (e *engine) writeBatch(ctx context.Context, scope vectorstore.Scope, rows []source, beforeWrite func(context.Context) error) error {
	texts := make([]string, len(rows))
	for i, row := range rows {
		texts[i] = strings.TrimSpace(row.chunk.Heading + "\n" + row.chunk.Content)
	}
	vectors, err := e.embed.EmbedDocuments(ctx, texts)
	if err != nil {
		return err
	}
	if len(vectors) != len(rows) {
		return errors.New("embedding count does not match document batch")
	}
	records := make([]vectorstore.Record, len(rows))
	for i, row := range rows {
		records[i] = vectorstore.Record{ChunkID: row.id, DocumentID: row.doc, ContentHash: row.chunk.ContentHash, Vector: vectors[i]}
	}
	if err := beforeWrite(ctx); err != nil {
		return err
	}
	return e.index.Upsert(ctx, scope, records)
}

// Delete removes a committed SQL deletion from its vector scope. nil chunkIDs
// targets the entire document (or base with documentID=0). An explicit empty
// slice is a no-op; re-splits should pass the exact retired chunk IDs.
func Delete(ctx context.Context, workspaceID, baseID, documentID int64, chunkIDs []int64) error {
	e, err := configured()
	if err != nil || e == nil || (chunkIDs != nil && len(chunkIDs) == 0) {
		return err
	}
	return e.deleteChunks(ctx, workspaceID, baseID, documentID, chunkIDs)
}

func (e *engine) deleteChunks(ctx context.Context, workspaceID, baseID, documentID int64, chunkIDs []int64) error {
	if workspaceID < 1 || baseID < 1 || documentID < 0 || len(chunkIDs) > maxCandidates {
		return errors.New("invalid knowledge deletion scope")
	}
	for _, id := range chunkIDs {
		if id < 1 {
			return errors.New("invalid knowledge deletion ID")
		}
	}
	if chunkIDs != nil && len(chunkIDs) == 0 {
		return nil
	}
	ctx, cancel := context.WithTimeout(ctx, 8*time.Second)
	defer cancel()
	if err := e.ensure(ctx); err != nil {
		return err
	}
	scope := vectorstore.Scope{WorkspaceID: workspaceID, KnowledgeBaseID: baseID, Namespace: e.namespace}
	lane := e.lane(scope)
	if err := lane.acquire(ctx); err != nil {
		return err
	}
	defer lane.release()
	lane.verifiedAt = time.Time{}
	if chunkIDs == nil {
		return e.index.Delete(ctx, scope, documentID, nil)
	}
	for offset := 0; offset < len(chunkIDs); offset += lookupBatch {
		if err := e.index.Delete(ctx, scope, documentID, chunkIDs[offset:min(offset+lookupBatch, len(chunkIDs))]); err != nil {
			return err
		}
	}
	return nil
}
