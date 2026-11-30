package vectorstore

import (
	"context"
	"errors"
	"fmt"
	"regexp"
	"strconv"
	"time"

	"github.com/QuantumNous/new-api/common"
)

type MilvusConfig struct {
	BaseURL, Token, Database, Collection string
	Dimension                            int
}

type Milvus struct {
	endpoint endpoint
	config   MilvusConfig
}

var collectionIdentifier = regexp.MustCompile(`^[A-Za-z_][A-Za-z0-9_]{0,254}$`)

func NewMilvus(config MilvusConfig) (*Milvus, error) {
	e, err := newEndpoint(config.BaseURL, config.Token)
	if err != nil {
		return nil, err
	}
	if config.Database == "" {
		config.Database = "default"
	}
	if !collectionIdentifier.MatchString(config.Database) || !collectionIdentifier.MatchString(config.Collection) || config.Dimension < 2 || config.Dimension > 8192 {
		return nil, errors.New("invalid Milvus configuration")
	}
	return &Milvus{e, config}, nil
}

func (m *Milvus) call(ctx context.Context, path string, payload map[string]any, dest any) error {
	if payload == nil {
		payload = make(map[string]any, 2)
	}
	payload["dbName"] = m.config.Database
	payload["collectionName"] = m.config.Collection
	var response struct {
		Code *int
		Data common.RawMessage
	}
	if err := m.endpoint.post(ctx, "/v2/vectordb/"+path, payload, &response); err != nil {
		return err
	}
	if response.Code == nil {
		return errors.New("missing Milvus response code")
	}
	if *response.Code != 0 {
		return fmt.Errorf("Milvus %s returned code %d", path, *response.Code)
	}
	if dest != nil && (len(response.Data) == 0 || string(response.Data) == "null" || common.Unmarshal(response.Data, dest) != nil) {
		return errors.New("invalid Milvus response data")
	}
	return nil
}

var scalarFields = map[string]string{
	"id": "VarChar", "scope_id": "VarChar", "chunk_id": "Int64", "document_id": "Int64", "content_hash": "VarChar",
}

// Ensure is safe for simultaneous API/worker startup. Existing collections
// are validated without altering schemas or replacing indexes.
func (m *Milvus) Ensure(ctx context.Context) error {
	ctx, cancel := context.WithTimeout(ctx, 90*time.Second)
	defer cancel()
	var exists struct{ Has *bool }
	if err := m.call(ctx, "collections/has", nil, &exists); err != nil {
		return err
	}
	if exists.Has == nil {
		return errors.New("invalid Milvus existence response")
	}
	if !*exists.Has {
		fields := make([]map[string]any, 0, 6)
		for _, name := range []string{"id", "scope_id", "chunk_id", "document_id", "content_hash"} {
			field := map[string]any{"fieldName": name, "dataType": scalarFields[name]}
			if scalarFields[name] == "VarChar" {
				field["elementTypeParams"] = map[string]int{"max_length": 64}
			}
			if name == "id" {
				field["isPrimary"] = true
			}
			fields = append(fields, field)
		}
		fields = append(fields, map[string]any{"fieldName": "embedding", "dataType": "FloatVector", "elementTypeParams": map[string]int{"dim": m.config.Dimension}})
		payload := map[string]any{
			"schema":      map[string]any{"autoID": false, "enableDynamicField": false, "fields": fields},
			"indexParams": []map[string]string{{"fieldName": "embedding", "indexName": "embedding_idx", "indexType": "FLAT", "metricType": "COSINE"}},
		}
		if err := m.call(ctx, "collections/create", payload, nil); err != nil {
			// Another process may have created exactly this collection.
			exists.Has = nil
			if probe := m.call(ctx, "collections/has", nil, &exists); probe != nil || exists.Has == nil || !*exists.Has {
				return err
			}
		}
	}
	loaded, err := m.describe(ctx)
	if err != nil || loaded {
		return err
	}
	if err := m.call(ctx, "collections/load", nil, nil); err != nil {
		return err
	}
	ticker := time.NewTicker(300 * time.Millisecond)
	defer ticker.Stop()
	for {
		var result struct{ LoadState string }
		if err := m.call(ctx, "collections/get_load_state", nil, &result); err != nil {
			return err
		}
		if result.LoadState == "LoadStateLoaded" {
			return nil
		}
		select {
		case <-ctx.Done():
			return ctx.Err()
		case <-ticker.C:
		}
	}
}

// Ready validates the actual collection and index without creating or loading it.
func (m *Milvus) Ready(ctx context.Context) error {
	loaded, err := m.describe(ctx)
	if err != nil {
		return err
	}
	if !loaded {
		return errors.New("Milvus knowledge collection is not loaded")
	}
	return nil
}

func (m *Milvus) describe(ctx context.Context) (bool, error) {
	var description struct {
		Load   string
		Fields []struct {
			Name, Type         string
			PrimaryKey, AutoID bool
			Params             []struct{ Key, Value string }
		}
		Indexes []struct{ FieldName, MetricType string }
	}
	if err := m.call(ctx, "collections/describe", nil, &description); err != nil {
		return false, err
	}
	validFields := 0
	for _, field := range description.Fields {
		if field.Name == "embedding" && field.Type == "FloatVector" {
			for _, param := range field.Params {
				if param.Key == "dim" && param.Value == strconv.Itoa(m.config.Dimension) {
					validFields++
				}
			}
		} else if want, ok := scalarFields[field.Name]; ok && want == field.Type && (field.Name != "id" || field.PrimaryKey && !field.AutoID) {
			validFields++
		}
	}
	cosineIndex := false
	for _, index := range description.Indexes {
		if index.FieldName == "embedding" && index.MetricType == "COSINE" {
			cosineIndex = true
		}
	}
	if validFields != 6 || !cosineIndex {
		return false, errors.New("Milvus knowledge collection schema, dimension or index mismatch")
	}
	return description.Load == "LoadStateLoaded", nil
}
