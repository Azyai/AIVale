// Package retrieval combines SQL-authorized knowledge chunks with an optional
// Milvus index. SQL remains the source of every passage returned to the caller.
package retrieval

import (
	"context"
	"crypto/sha256"
	"errors"
	"fmt"
	"math"
	"os"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/QuantumNous/new-api/service/agentknowledge/vectorstore"
)

type embeddingClient interface {
	EmbedDocuments(context.Context, []string) ([][]float32, error)
	EmbedQuery(context.Context, string) ([]float32, error)
}

type vectorIndex interface {
	Ensure(context.Context) error
	Ready(context.Context) error
	Existing(context.Context, vectorstore.Scope, []int64) ([]vectorstore.Hit, error)
	Upsert(context.Context, vectorstore.Scope, []vectorstore.Record) error
	Search(context.Context, vectorstore.Scope, []float32, int) ([]vectorstore.Hit, error)
	Delete(context.Context, vectorstore.Scope, int64, []int64) error
}

type engine struct {
	embed       embeddingClient
	index       vectorIndex
	namespace   string
	fingerprint string
	minScore    float64
	// A bounded set of gates serializes reconciliation for a base without
	// retaining a lock, corpus or queued goroutine per customer. Hash collisions
	// only serialize otherwise independent operations.
	lanes [32]indexLane
	setup indexLane
}

type indexLane struct {
	gate       chan struct{}
	snapshot   [32]byte
	verifiedAt time.Time
}

func newEngine(embed embeddingClient, index vectorIndex, namespace string, minScore float64) *engine {
	e := &engine{embed: embed, index: index, namespace: namespace, minScore: minScore}
	e.setup.gate = make(chan struct{}, 1)
	for i := range e.lanes {
		e.lanes[i].gate = make(chan struct{}, 1)
	}
	return e
}

func (l *indexLane) acquire(ctx context.Context) error {
	select {
	case l.gate <- struct{}{}:
		return nil
	case <-ctx.Done():
		return ctx.Err()
	}
}

func (l *indexLane) release() { <-l.gate }

func (e *engine) lane(scope vectorstore.Scope) *indexLane {
	return &e.lanes[(uint64(scope.WorkspaceID)*31+uint64(scope.KnowledgeBaseID))%uint64(len(e.lanes))]
}

func (e *engine) ensure(ctx context.Context) error {
	if err := e.setup.acquire(ctx); err != nil {
		return err
	}
	defer e.setup.release()
	if time.Since(e.setup.verifiedAt) < time.Minute {
		return nil
	}
	if err := e.index.Ensure(ctx); err != nil {
		return err
	}
	e.setup.verifiedAt = time.Now()
	return nil
}

var readProfiles = sync.OnceValue(func() profileSet { return loadProfiles(os.LookupEnv) })

type profileSlot struct {
	engine *engine
	err    error
}

type profileSet struct{ primary, candidate, previous profileSlot }

func configured() (*engine, error) {
	p := readProfiles().primary
	return p.engine, p.err
}

// Enabled reports that vector retrieval was requested. Misconfiguration is
// surfaced as degraded retrieval, never as a silently healthy hybrid index.
func Enabled() bool {
	e, err := configured()
	return e != nil || err != nil
}

// GenerationEnabled opts in to staging a generation. Once created, SQL owns
// the active selector even on processes that did not set this flag.
func GenerationEnabled() bool {
	enabled, _ := strconv.ParseBool(strings.TrimSpace(os.Getenv("RAG_VECTOR_GENERATIONS")))
	return enabled && Enabled()
}

func loadProfiles(lookup func(string) (string, bool)) profileSet {
	raw, _ := lookup("RAG_VECTOR_ENABLED")
	if strings.TrimSpace(raw) == "" {
		return profileSet{}
	}
	enabled, err := strconv.ParseBool(strings.TrimSpace(raw))
	if err != nil {
		return profileSet{primary: profileSlot{err: errors.New("RAG_VECTOR_ENABLED must be a boolean")}}
	}
	if !enabled {
		return profileSet{}
	}
	fields := []string{"VECTOR_NAMESPACE", "MILVUS_COLLECTION", "MILVUS_DATABASE", "MILVUS_BASE_URL", "MILVUS_TOKEN", "EMBEDDING_BASE_URL", "EMBEDDING_API_KEY", "EMBEDDING_MODEL", "EMBEDDING_PROVIDER", "EMBEDDING_QUERY_PREFIX", "EMBEDDING_DIMENSION", "VECTOR_MIN_SCORE"}
	base := make(map[string]string, len(fields))
	for _, key := range fields {
		base[key], _ = lookup("RAG_" + key)
	}
	buildSlot := func(prefix string) profileSlot {
		values := make(map[string]string, len(base))
		found := false
		for _, key := range fields {
			value, ok := lookup(prefix + key)
			if ok {
				found = true
			} else {
				value = base[key]
			}
			values[key] = value
		}
		if !found && prefix != "RAG_" {
			return profileSlot{}
		}
		// A new service address may point to a different trust domain. Only
		// reuse credentials at the same configured base URL.
		for _, pair := range [][2]string{{"MILVUS_BASE_URL", "MILVUS_TOKEN"}, {"EMBEDDING_BASE_URL", "EMBEDDING_API_KEY"}} {
			if strings.TrimRight(strings.TrimSpace(values[pair[0]]), "/") != strings.TrimRight(strings.TrimSpace(base[pair[0]]), "/") {
				values[pair[1]], _ = lookup(prefix + pair[1])
			}
		}
		e, err := buildProfile(values)
		return profileSlot{engine: e, err: err}
	}
	return profileSet{primary: buildSlot("RAG_"), candidate: buildSlot("RAG_CANDIDATE_"), previous: buildSlot("RAG_PREVIOUS_")}
}

func buildProfile(values map[string]string) (*engine, error) {
	namespace := strings.TrimSpace(values["VECTOR_NAMESPACE"])
	collection := strings.TrimSpace(values["MILVUS_COLLECTION"])
	if namespace == "" || collection == "" {
		return nil, errors.New("RAG_VECTOR_NAMESPACE and RAG_MILVUS_COLLECTION are required")
	}
	dim, err := strconv.Atoi(strings.TrimSpace(values["EMBEDDING_DIMENSION"]))
	if err != nil || dim < 1 {
		return nil, errors.New("RAG_EMBEDDING_DIMENSION must be positive")
	}
	minScore := 0.5
	if v := strings.TrimSpace(values["VECTOR_MIN_SCORE"]); v != "" {
		minScore, err = strconv.ParseFloat(v, 64)
		if err != nil || math.IsNaN(minScore) || math.IsInf(minScore, 0) || minScore < -1 || minScore > 1 {
			return nil, errors.New("RAG_VECTOR_MIN_SCORE must be a cosine score between -1 and 1")
		}
	}
	model := vectorstore.EmbeddingConfig{Provider: strings.TrimSpace(values["EMBEDDING_PROVIDER"]), BaseURL: strings.TrimSpace(values["EMBEDDING_BASE_URL"]), APIKey: values["EMBEDDING_API_KEY"], Model: strings.TrimSpace(values["EMBEDDING_MODEL"]), Dimension: dim, QueryPrefix: values["EMBEDDING_QUERY_PREFIX"]}
	embed, err := vectorstore.NewEmbedder(model)
	if err != nil {
		return nil, err
	}
	storage := vectorstore.MilvusConfig{BaseURL: strings.TrimSpace(values["MILVUS_BASE_URL"]), Token: values["MILVUS_TOKEN"], Database: strings.TrimSpace(values["MILVUS_DATABASE"]), Collection: collection, Dimension: dim}
	if storage.Database == "" {
		storage.Database = "default"
	}
	index, err := vectorstore.NewMilvus(storage)
	if err != nil {
		return nil, err
	}
	// The namespace includes the operator's deployment/index generation and the
	// vectorizer identity. API key rotation does not invalidate document vectors.
	id := fmt.Sprintf("%x", sha256.Sum256([]byte(strings.Join([]string{"knowledge-v1", namespace, model.Provider, model.BaseURL, model.Model, strconv.Itoa(dim), model.QueryPrefix}, "\x00"))))
	e := newEngine(embed, index, id, minScore)
	e.fingerprint = fmt.Sprintf("%x", sha256.Sum256([]byte(strings.Join([]string{"knowledge-profile-v1", id, strings.TrimRight(storage.BaseURL, "/"), storage.Database, storage.Collection}, "\x00"))))
	return e, nil
}
