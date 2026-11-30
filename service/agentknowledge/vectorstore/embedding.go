package vectorstore

import (
	"context"
	"errors"
	"net/url"
	"strings"
	"unicode/utf8"
)

type EmbeddingConfig struct {
	Provider, BaseURL, APIKey, Model, QueryPrefix string
	Dimension                                     int
}

type Embedder struct {
	endpoint endpoint
	config   EmbeddingConfig
}

func NewEmbedder(config EmbeddingConfig) (*Embedder, error) {
	e, err := newEndpoint(config.BaseURL, config.APIKey)
	if err != nil {
		return nil, err
	}
	if config.Provider != "openai" && config.Provider != "ollama" || strings.TrimSpace(config.Model) == "" || len(config.Model) > 256 || len(config.QueryPrefix) > 1024 || config.Dimension < 2 || config.Dimension > 8192 {
		return nil, errors.New("invalid embedding configuration")
	}
	u, _ := url.Parse(e.base)
	if config.Provider == "openai" && u.Path == "" {
		e.base += "/v1"
	}
	return &Embedder{e, config}, nil
}

func (e *Embedder) EmbedQuery(ctx context.Context, query string) ([]float32, error) {
	if strings.TrimSpace(query) == "" {
		return nil, errors.New("empty embedding query")
	}
	vectors, err := e.EmbedDocuments(ctx, []string{e.config.QueryPrefix + query})
	if err != nil {
		return nil, err
	}
	return vectors[0], nil
}

func (e *Embedder) EmbedDocuments(ctx context.Context, texts []string) ([][]float32, error) {
	if len(texts) == 0 || len(texts) > 64 {
		return nil, errors.New("invalid embedding batch size")
	}
	total := 0
	for _, s := range texts {
		total += len(s)
		if strings.TrimSpace(s) == "" || !utf8.ValidString(s) || len(s) > 64<<10 || total > 1<<20 {
			return nil, errors.New("invalid embedding input")
		}
	}
	payload := map[string]any{"model": e.config.Model, "input": texts}
	var vectors [][]float32
	if e.config.Provider == "ollama" {
		var body struct{ Embeddings [][]float32 }
		if err := e.endpoint.post(ctx, "/api/embed", payload, &body); err != nil {
			return nil, err
		}
		vectors = body.Embeddings
	} else {
		payload["encoding_format"] = "float"
		var body struct {
			Data []struct {
				Index     *int
				Embedding []float32
			}
		}
		if err := e.endpoint.post(ctx, "/embeddings", payload, &body); err != nil {
			return nil, err
		}
		if len(body.Data) != len(texts) {
			return nil, errors.New("embedding result count mismatch")
		}
		vectors = make([][]float32, len(texts))
		for _, entry := range body.Data {
			if entry.Index == nil || *entry.Index < 0 || *entry.Index >= len(texts) || vectors[*entry.Index] != nil {
				return nil, errors.New("invalid embedding result index")
			}
			vectors[*entry.Index] = entry.Embedding
		}
	}
	if len(vectors) != len(texts) {
		return nil, errors.New("embedding result count mismatch")
	}
	for _, v := range vectors {
		if !validVector(v, e.config.Dimension) {
			return nil, errors.New("invalid embedding vector or dimension")
		}
	}
	return vectors, nil
}
