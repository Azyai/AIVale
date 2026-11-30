package retrieval

import (
	"context"
	"errors"
	"time"

	"github.com/QuantumNous/new-api/service/agentknowledge/vectorstore"
	agenttypes "github.com/QuantumNous/new-api/types/agent"
)

var ErrProfileUnavailable = errors.New("knowledge index profile is not configured on this process")

func (s profileSlot) id() (string, error) {
	if s.err != nil || s.engine == nil {
		return "", s.err
	}
	return s.engine.fingerprint, nil
}

// Slots only supply local configuration. SQL selects an immutable fingerprint
// for each request and for every background mutation.
func PrimaryProfile() (string, error)   { return readProfiles().primary.id() }
func CandidateProfile() (string, error) { return readProfiles().candidate.id() }
func PreviousProfile() (string, error)  { return readProfiles().previous.id() }

func (p profileSet) resolve(fingerprint string) (*engine, error) {
	if len(fingerprint) == 64 {
		for _, s := range []profileSlot{p.primary, p.candidate, p.previous} {
			if s.engine != nil && s.err == nil && s.engine.fingerprint == fingerprint {
				return s.engine, nil
			}
		}
	}
	return nil, ErrProfileUnavailable
}

func CheckProfile(fingerprint string) error {
	_, err := readProfiles().resolve(fingerprint)
	return err
}

// PrepareProfile is the explicit write-capable collection provisioning path.
func PrepareProfile(ctx context.Context, fingerprint string) error {
	e, err := readProfiles().resolve(fingerprint)
	if err != nil {
		return err
	}
	return e.index.Ensure(ctx)
}

// ProbeProfile exercises the configured document/query embedding paths and
// collection search. The synthetic scope cannot overlap a business namespace.
func ProbeProfile(ctx context.Context, fingerprint string) error {
	e, err := readProfiles().resolve(fingerprint)
	if err != nil {
		return err
	}
	ctx, cancel := context.WithTimeout(ctx, 90*time.Second)
	defer cancel()
	if err = e.index.Ensure(ctx); err != nil {
		return err
	}
	if _, err = e.embed.EmbedDocuments(ctx, []string{"知识库索引连接检查"}); err != nil {
		return err
	}
	vector, err := e.embed.EmbedQuery(ctx, "索引连接检查")
	if err != nil {
		return err
	}
	scope := vectorstore.Scope{WorkspaceID: 1, KnowledgeBaseID: 1, Namespace: "probe/" + e.namespace}
	_, err = e.index.Search(ctx, scope, vector, 1)
	return err
}

func IndexProfile(ctx context.Context, fingerprint string, workspaceID int64, chunks []agenttypes.KnowledgeChunk, beforeWrite func(context.Context) error) error {
	e, err := readProfiles().resolve(fingerprint)
	if err != nil {
		return err
	}
	if beforeWrite == nil {
		return errors.New("knowledge index write requires a lease guard")
	}
	return e.indexChunks(ctx, workspaceID, chunks, beforeWrite)
}

// VerifyProfile checks the actual loaded collection and strong-reads the
// authorized chunk IDs, document IDs and content hashes. It never repairs
// missing vectors and never uses the interactive search readiness cache.
func VerifyProfile(ctx context.Context, fingerprint string, workspaceID int64, chunks []agenttypes.KnowledgeChunk) error {
	e, err := readProfiles().resolve(fingerprint)
	if err != nil {
		return err
	}
	return e.verify(ctx, workspaceID, chunks)
}

func (e *engine) verify(ctx context.Context, workspaceID int64, chunks []agenttypes.KnowledgeChunk) error {
	bases, err := e.corpora(workspaceID, chunks)
	if err != nil {
		return err
	}
	if err = e.index.Ready(ctx); err != nil {
		return err
	}
	for _, b := range bases {
		if err = e.reconcile(ctx, b, nil, false); err != nil {
			return err
		}
	}
	return nil
}

func DeleteProfile(ctx context.Context, fingerprint string, workspaceID, baseID, documentID int64, ids []int64) error {
	e, err := readProfiles().resolve(fingerprint)
	if err != nil {
		return err
	}
	return e.deleteChunks(ctx, workspaceID, baseID, documentID, ids)
}

// SearchProfile always returns a usable lexical answer on vector failure as
// well as the underlying bounded error for the caller's health accounting.
func SearchProfile(ctx context.Context, fingerprint string, workspaceID int64, candidates []agenttypes.KnowledgeChunk, query string, topK, maxChars int, lexical lexicalRank) (agenttypes.KnowledgeSearchResult, error) {
	e, err := readProfiles().resolve(fingerprint)
	if err != nil {
		result := lexical(query, candidates, topK, maxChars)
		result.Degraded = true
		return result, err
	}
	return e.searchChecked(ctx, workspaceID, candidates, query, topK, maxChars, lexical)
}
