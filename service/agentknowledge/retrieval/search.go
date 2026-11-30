package retrieval

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"math"
	"sort"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"

	agenttypes "github.com/QuantumNous/new-api/types/agent"
)

type lexicalRank = func(string, []agenttypes.KnowledgeChunk, int, int) agenttypes.KnowledgeSearchResult

// Search operates on canonical candidates already authorized by the caller.
// Remote hits supply IDs and similarity only. Never construct a passage,
// citation or permission decision from fields returned by the vector store.
func Search(ctx context.Context, workspaceID int64, candidates []agenttypes.KnowledgeChunk, query string, topK, maxChars int, lexical lexicalRank) agenttypes.KnowledgeSearchResult {
	e, configErr := configured()
	if e == nil {
		result := lexical(query, candidates, topK, maxChars)
		result.Degraded = configErr != nil && len(candidates) > 0
		return result
	}
	return e.search(ctx, workspaceID, candidates, query, topK, maxChars, lexical)
}

func (e *engine) search(ctx context.Context, workspaceID int64, candidates []agenttypes.KnowledgeChunk, query string, topK, maxChars int, lexical lexicalRank) agenttypes.KnowledgeSearchResult {
	r, _ := e.searchChecked(ctx, workspaceID, candidates, query, topK, maxChars, lexical)
	return r
}

func (e *engine) searchChecked(ctx context.Context, workspaceID int64, candidates []agenttypes.KnowledgeChunk, query string, topK, maxChars int, lexical lexicalRank) (agenttypes.KnowledgeSearchResult, error) {
	fallback := func(err error) (agenttypes.KnowledgeSearchResult, error) {
		r := lexical(query, candidates, topK, maxChars)
		r.Degraded = err != nil
		return r, err
	}
	if len(candidates) == 0 || topK < 1 || topK > 8 || maxChars < 1 || strings.IndexFunc(query, func(r rune) bool { return unicode.IsLetter(r) || unicode.IsDigit(r) }) < 0 {
		return fallback(nil)
	}
	ctx, cancel := context.WithTimeout(ctx, 8*time.Second)
	defer cancel()
	bases, err := e.corpora(workspaceID, candidates)
	if err != nil {
		return fallback(err)
	}
	for _, b := range bases {
		if err := e.reconcile(ctx, b, nil, true); err != nil {
			return fallback(err)
		}
	}
	vector, err := e.embed.EmbedQuery(ctx, query)
	if err != nil {
		return fallback(err)
	}
	type match struct {
		row   source
		score float64
	}
	var matches []match
	stale := false
	for _, b := range bases {
		// Oversample before parent collapse, revision checks and budget limits.
		hits, err := e.index.Search(ctx, b.scope, vector, max(16, 4*topK))
		if err != nil {
			return fallback(err)
		}
		sources := make(map[int64]source, len(b.rows))
		for _, row := range b.rows {
			sources[row.id] = row
		}
		for _, h := range hits {
			row, ok := sources[h.ChunkID]
			if !ok || row.doc != h.DocumentID || row.chunk.ContentHash != h.ContentHash {
				stale = true
				continue
			}
			if !math.IsNaN(h.Score) && !math.IsInf(h.Score, 0) && h.Score >= e.minScore {
				matches = append(matches, match{row: row, score: h.Score})
			}
		}
	}
	if len(matches) == 0 {
		if stale {
			return fallback(errors.New("knowledge search results are stale"))
		}
		return fallback(nil)
	}
	sort.Slice(matches, func(i, j int) bool {
		if matches[i].score != matches[j].score {
			return matches[i].score > matches[j].score
		}
		return matches[i].row.id < matches[j].row.id
	})
	semantic := make([]agenttypes.KnowledgeChunk, len(matches))
	for i, m := range matches {
		semantic[i] = m.row.chunk
	}
	// The existing lexical ranker selects at most eight full passages. Give it
	// enough room to rank its shortlist; fusion applies the caller's real budget.
	keywords := lexical(query, candidates, 8, 8*32000)
	return fuse(candidates, keywords.Hits, semantic, topK, maxChars), nil
}

func passageKey(c agenttypes.KnowledgeChunk) string {
	if c.ParentContent == "" {
		return "chunk/" + c.ID
	}
	sum := sha256.Sum256([]byte(c.ParentContent))
	return "parent/" + c.DocumentID + "/" + hex.EncodeToString(sum[:])
}

// Reciprocal rank fusion combines ordered lists without treating cosine
// similarities and lexical scores as comparable numbers.
func fuse(candidates, keywords, semantic []agenttypes.KnowledgeChunk, topK, maxChars int) agenttypes.KnowledgeSearchResult {
	canonical := make(map[string]agenttypes.KnowledgeChunk, len(candidates))
	for _, c := range candidates {
		canonical[c.ID] = c
	}
	type entry struct {
		chunk agenttypes.KnowledgeChunk
		score float64
	}
	byKey := make(map[string]*entry)
	var ranked []*entry
	for _, list := range [][]agenttypes.KnowledgeChunk{keywords, semantic} {
		seen := make(map[string]bool)
		for _, hit := range list {
			c, found := canonical[hit.ID]
			if !found {
				continue
			}
			key := passageKey(c)
			if seen[key] {
				continue
			}
			seen[key] = true
			item := byKey[key]
			if item == nil {
				item = &entry{chunk: c}
				byKey[key] = item
				ranked = append(ranked, item)
			}
			item.score += 1 / (60 + float64(len(seen)))
		}
	}
	// In a tie preserve the existing lexical ordering, then the semantic order.
	sort.SliceStable(ranked, func(i, j int) bool { return ranked[i].score > ranked[j].score })
	result := agenttypes.KnowledgeSearchResult{RetrievalMode: "hybrid", Hits: []agenttypes.KnowledgeChunk{}}
	for _, entry := range ranked {
		c := entry.chunk
		if c.ParentContent != "" {
			c.Content, c.ParentContent = c.ParentContent, ""
			sum := sha256.Sum256([]byte(c.Content))
			c.ContentHash = hex.EncodeToString(sum[:])
		}
		c.CharacterCount = utf8.RuneCountInString(c.Content)
		if c.CharacterCount > maxChars {
			continue
		}
		maxChars -= c.CharacterCount
		c.Score = math.Round(entry.score*1e6) / 1e6
		result.Hits = append(result.Hits, c)
		if len(result.Hits) == topK {
			break
		}
	}
	return result
}
