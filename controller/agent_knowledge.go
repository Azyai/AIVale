package controller

import (
	"errors"
	"io"
	"mime"
	"net/http"
	"strconv"
	"strings"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/pkg/agentapi"
	"github.com/QuantumNous/new-api/repository/agentknowledge"
	"github.com/QuantumNous/new-api/service/agentknowledge/application"
	agenttypes "github.com/QuantumNous/new-api/types/agent"
	"github.com/gin-gonic/gin"
)

func AgentKnowledgeEndpoint(c *gin.Context) {
	identity, ok := agentPersonalWorkspaceIdentity(c)
	if !ok {
		return
	}
	if c.Request.URL.RawQuery != "" || c.Request.URL.ForceQuery {
		agentapi.WriteError(c, agenttypes.NewInvalidArgument("query", "This operation does not accept query parameters"))
		return
	}
	workspaceID, err := agentapi.ParseID(c.Param("workspace_id"))
	if err != nil {
		agentapi.WriteError(c, err)
		return
	}
	var id, documentID int64
	if raw := c.Param("knowledge_base_id"); raw != "" {
		id, err = agentapi.ParseID(raw)
		if err != nil {
			agentapi.WriteError(c, err)
			return
		}
	}
	if raw := c.Param("document_id"); raw != "" {
		documentID, err = agentapi.ParseID(raw)
		if err != nil {
			agentapi.WriteError(c, err)
			return
		}
	}
	service := application.NewWithIndex(agentknowledge.New(model.DB, identity), model.DB)
	ctx := c.Request.Context()
	var result any
	status := http.StatusOK
	switch {
	case c.Request.Method == http.MethodGet:
		switch {
		case documentID > 0:
			result, err = service.Document(ctx, workspaceID, id, documentID)
		case strings.HasSuffix(c.FullPath(), "/documents"):
			var items []agenttypes.KnowledgeDocument
			items, err = service.Documents(ctx, workspaceID, id)
			result = map[string]any{"items": items}
		case id > 0:
			result, err = service.Get(ctx, workspaceID, id)
		default:
			var items []agenttypes.KnowledgeBase
			items, err = service.List(ctx, workspaceID)
			result = map[string]any{"items": items}
		}
	case c.Request.Method == http.MethodPost && (strings.HasSuffix(c.FullPath(), "/documents") || strings.HasSuffix(c.FullPath(), "/preview")):
		var name string
		var data []byte
		var options agenttypes.KnowledgeSplitOptions
		name, data, options, err = readKnowledgeUpload(c)
		if err != nil {
			break
		}
		var prepared application.PreparedDocument
		prepared, err = service.Prepare(ctx, workspaceID, id, name, data, options)
		if err != nil {
			break
		}
		if strings.HasSuffix(c.FullPath(), "/preview") {
			result = application.Preview(prepared)
			break
		}
		var key string
		key, err = agentapi.ReadIdempotencyKey(c)
		if err != nil {
			break
		}
		result, err = service.Upload(ctx, workspaceID, id, prepared, key)
		status = http.StatusCreated
	case strings.HasSuffix(c.FullPath(), "/reprocess"):
		var fields map[string]common.RawMessage
		fields, err = agentapi.ReadJSONObject(c, "split_mode", "chunk_size", "chunk_overlap", "child_chunk_size", "expected_revision")
		if err != nil {
			break
		}
		var revision int64
		revision, err = agentapi.ParseJSONRevision(fields["expected_revision"])
		if err != nil {
			break
		}
		options := application.DefaultOptions()
		wire, _ := common.Marshal(fields)
		if common.Unmarshal(wire, &options) != nil {
			err = agenttypes.NewInvalidArgument("body", "Invalid splitting options")
			break
		}
		result, err = service.Reprocess(ctx, workspaceID, id, documentID, revision, options)
	case strings.HasSuffix(c.FullPath(), "/preview-retrieval"):
		var fields map[string]common.RawMessage
		fields, err = agentapi.ReadJSONObject(c, "knowledge_base_ids", "query")
		if err != nil {
			break
		}
		var refs []string
		var query string
		if common.Unmarshal(fields["knowledge_base_ids"], &refs) != nil || common.Unmarshal(fields["query"], &query) != nil {
			err = agenttypes.NewInvalidArgument("body", "Invalid retrieval preview")
			break
		}
		result, err = service.PreviewAgentRetrieval(ctx, workspaceID, refs, query)
	case strings.HasSuffix(c.FullPath(), "/search"):
		var fields map[string]common.RawMessage
		fields, err = agentapi.ReadJSONObject(c, "query", "top_k")
		if err != nil {
			break
		}
		input := struct {
			Query string `json:"query"`
			TopK  int    `json:"top_k"`
		}{TopK: 5}
		wire, _ := common.Marshal(fields)
		if common.Unmarshal(wire, &input) != nil {
			err = agenttypes.NewInvalidArgument("body", "Invalid retrieval query")
			break
		}
		result, err = service.Search(ctx, workspaceID, id, input.Query, input.TopK)
	case c.Request.Method == http.MethodDelete:
		if documentID > 0 {
			_, err = agentapi.ReadJSONObject(c)
			if err == nil {
				err = service.DeleteDocument(ctx, workspaceID, id, documentID)
			}
		} else {
			var fields map[string]common.RawMessage
			fields, err = agentapi.ReadJSONObject(c, "expected_revision")
			if err != nil {
				break
			}
			var revision int64
			revision, err = agentapi.ParseJSONRevision(fields["expected_revision"])
			if err == nil {
				err = service.Delete(ctx, workspaceID, id, revision)
			}
		}
		result = map[string]bool{"deleted": true}
	default:
		allowed := []string{"name", "description"}
		if id > 0 {
			allowed = append(allowed, "expected_revision")
		}
		var fields map[string]common.RawMessage
		fields, err = agentapi.ReadJSONObject(c, allowed...)
		if err != nil {
			break
		}
		var input struct {
			Name        string `json:"name"`
			Description string `json:"description"`
			Revision    int64  `json:"expected_revision"`
		}
		wire, _ := common.Marshal(fields)
		if common.Unmarshal(wire, &input) != nil {
			err = agenttypes.NewInvalidArgument("body", "Invalid knowledge base metadata")
			break
		}
		key := ""
		if id == 0 {
			key, err = agentapi.ReadIdempotencyKey(c)
			status = http.StatusCreated
		} else {
			input.Revision, err = agentapi.ParseJSONRevision(fields["expected_revision"])
		}
		if err != nil {
			break
		}
		result, err = service.Save(ctx, workspaceID, id, input.Name, input.Description, input.Revision, key)
	}
	if err != nil {
		agentapi.WriteError(c, err)
		return
	}
	agentapi.WriteSuccess(c, status, "OK", result)
}

// Multipart data is streamed into bounded memory; filenames are never used as
// filesystem paths and Gin's disk-backed multipart parsing is not invoked.
func readKnowledgeUpload(c *gin.Context) (name string, data []byte, options agenttypes.KnowledgeSplitOptions, err error) {
	options = application.DefaultOptions()
	contentTypes := c.Request.Header.Values("Content-Type")
	encodings := c.Request.Header.Values("Content-Encoding")
	if len(contentTypes) != 1 || len(encodings) > 1 || len(encodings) == 1 && encodings[0] != "" && !strings.EqualFold(encodings[0], "identity") {
		err = agenttypes.NewInvalidArgument("content_type", "A single uncompressed multipart form is required")
		return
	}
	media, _, parseErr := mime.ParseMediaType(contentTypes[0])
	if parseErr != nil || media != "multipart/form-data" {
		err = agenttypes.NewInvalidArgument("content_type", "Use multipart/form-data to upload a document")
		return
	}
	c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, application.MaxFileBytes+(64<<10))
	reader, e := c.Request.MultipartReader()
	if e != nil {
		err = agenttypes.NewInvalidArgument("body", "Invalid multipart form")
		return
	}
	seen := map[string]bool{}
	for {
		part, e := reader.NextPart()
		if e == io.EOF {
			break
		}
		if e != nil {
			err = knowledgeMultipartError(e)
			return
		}
		field := part.FormName()
		if seen[field] {
			part.Close()
			err = agenttypes.NewInvalidArgument("body", "Multipart fields must be unique")
			return
		}
		seen[field] = true
		limit := int64(64)
		if field == "file" {
			limit = application.MaxFileBytes
		}
		value, e := io.ReadAll(io.LimitReader(part, limit+1))
		part.Close()
		if e != nil {
			err = knowledgeMultipartError(e)
			return
		}
		if int64(len(value)) > limit {
			err = agenttypes.NewError(agenttypes.PayloadTooLarge, nil)
			return
		}
		if field == "file" {
			name, data = part.FileName(), value
			if name == "" {
				err = agenttypes.NewInvalidArgument("file", "One named document file is required")
				return
			}
			continue
		}
		if part.FileName() != "" {
			err = agenttypes.NewInvalidArgument("body", "Only the file field may contain a file")
			return
		}
		switch field {
		case "split_mode":
			options.SplitMode = string(value)
		case "chunk_size", "chunk_overlap", "child_chunk_size":
			n, e := strconv.Atoi(string(value))
			if e != nil || strconv.Itoa(n) != string(value) {
				err = agenttypes.NewInvalidArgument("body", "Splitting limits must be canonical integers")
				return
			}
			switch field {
			case "chunk_size":
				options.ChunkSize = n
			case "chunk_overlap":
				options.ChunkOverlap = n
			case "child_chunk_size":
				options.ChildChunkSize = n
			}
		default:
			err = agenttypes.NewInvalidArgument("body", "The multipart form contains an unsupported field")
			return
		}
	}
	if !seen["file"] {
		err = agenttypes.NewInvalidArgument("file", "One document file is required")
	}
	return
}
func knowledgeMultipartError(err error) error {
	var large *http.MaxBytesError
	if errors.As(err, &large) {
		return agenttypes.NewError(agenttypes.PayloadTooLarge, nil)
	}
	return agenttypes.NewInvalidArgument("body", "The multipart request could not be read")
}
