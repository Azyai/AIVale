package dataset

import (
	"errors"
	"io"
	"mime"
	"net/http"
	"net/url"
	"strconv"
	"strings"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/middleware"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/pkg/agentapi"
	datasetrepo "github.com/QuantumNous/new-api/repository/dataset"
	datasets "github.com/QuantumNous/new-api/service/dataset"
	agenttypes "github.com/QuantumNous/new-api/types/agent"
	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
)

// Endpoint parses only this namespace's bounded public contract. Authorization,
// immutable content and SQL transactions stay outside the transport adapter.
func Endpoint(c *gin.Context) {
	defer agentapi.Recover(c)
	identity, ok := middleware.GetAgentWorkspaceReadIdentity(c)
	if !ok {
		writeError(c, agenttypes.NewError(agenttypes.AuthRequired, nil))
		return
	}
	workspaceID, err := agentapi.ParseID(c.Param("workspace_id"))
	if err != nil {
		writeError(c, err)
		return
	}
	service := datasets.New(&datasetrepo.Repository{DB: model.DB, Identity: identity, WorkspaceID: workspaceID})
	var id, versionID int64
	if value := c.Param("dataset_id"); value != "" {
		id, err = agentapi.ParseID(value)
		if err != nil {
			writeError(c, err)
			return
		}
	}
	if value := c.Param("version_id"); value != "" {
		versionID, err = agentapi.ParseID(value)
		if err != nil {
			writeError(c, err)
			return
		}
	}
	if c.Request.Method == http.MethodGet {
		if id == 0 {
			list(c, service)
			return
		}
		if c.Request.URL.RawQuery != "" || c.Request.URL.ForceQuery {
			writeError(c, agenttypes.NewInvalidArgument("query", "This operation does not accept query parameters"))
			return
		}
		if versionID > 0 {
			download := strings.HasSuffix(c.FullPath(), "/download")
			version, content, err := service.Version(c.Request.Context(), id, versionID, download)
			if err != nil {
				writeError(c, err)
				return
			}
			if download {
				c.Header("Cache-Control", "no-store")
				c.Header("X-Content-Type-Options", "nosniff")
				c.Header("Content-Disposition", mime.FormatMediaType("attachment", map[string]string{"filename": version.Filename}))
				c.Header("Content-Length", strconv.Itoa(len(content)))
				c.Data(http.StatusOK, "application/octet-stream", []byte(content))
				return
			}
			agentapi.WriteSuccess(c, http.StatusOK, "OK", version)
			return
		}
		if strings.HasSuffix(c.FullPath(), "/versions") {
			result, err := service.Versions(c.Request.Context(), id)
			if err != nil {
				writeError(c, err)
				return
			}
			agentapi.WriteSuccess(c, http.StatusOK, "OK", result)
			return
		}
		result, err := service.Detail(c.Request.Context(), id)
		if err != nil {
			writeError(c, err)
			return
		}
		agentapi.WriteSuccess(c, http.StatusOK, "OK", result)
		return
	}
	if c.Request.Method == http.MethodPost && id > 0 {
		upload(c, service, id)
		return
	}
	fields, err := agentapi.ReadJSONObject(c, "name", "description", "purpose", "expected_revision")
	if err != nil {
		writeError(c, err)
		return
	}
	var revision int64
	if id > 0 {
		revision, err = agentapi.ParseJSONRevision(fields["expected_revision"])
		if err != nil {
			writeError(c, err)
			return
		}
	} else if _, exists := fields["expected_revision"]; exists {
		writeError(c, agenttypes.NewInvalidArgument("expected_revision", "Create does not accept a revision"))
		return
	}
	if c.Request.Method == http.MethodDelete {
		if len(fields) != 1 {
			writeError(c, agenttypes.NewInvalidArgument("body", "Delete accepts only expected_revision"))
			return
		}
		if err := service.Delete(c.Request.Context(), id, revision); err != nil {
			writeError(c, err)
			return
		}
		agentapi.WriteSuccess(c, http.StatusOK, "OK", gin.H{"id": strconv.FormatInt(id, 10), "deleted": true})
		return
	}
	input := datasets.Metadata{Purpose: "general"}
	for _, field := range []struct {
		name   string
		target *string
	}{{"name", &input.Name}, {"description", &input.Description}, {"purpose", &input.Purpose}} {
		if raw, exists := fields[field.name]; exists {
			if common.GetJsonType(raw) != "string" || common.Unmarshal(raw, field.target) != nil {
				writeError(c, agenttypes.NewInvalidArgument(field.name, "A text value is required"))
				return
			}
		}
	}
	if id == 0 {
		key, err := agentapi.ReadIdempotencyKey(c)
		if err != nil {
			writeError(c, err)
			return
		}
		result, err := service.Create(c.Request.Context(), input, key)
		if err != nil {
			writeError(c, err)
			return
		}
		agentapi.WriteSuccess(c, http.StatusCreated, "OK", result)
		return
	}
	result, err := service.Update(c.Request.Context(), id, revision, input)
	if err != nil {
		writeError(c, err)
		return
	}
	agentapi.WriteSuccess(c, http.StatusOK, "OK", result)
}

func list(c *gin.Context, service *datasets.Service) {
	values, err := url.ParseQuery(c.Request.URL.RawQuery)
	if err != nil {
		writeError(c, agenttypes.NewInvalidArgument("query", "Query encoding is invalid"))
		return
	}
	query := ""
	if entries, exists := values["q"]; exists {
		if len(entries) != 1 {
			writeError(c, agenttypes.NewInvalidArgument("q", "Search must have one value"))
			return
		}
		query = entries[0]
		delete(values, "q")
	}
	if _, exists := values["sort"]; exists {
		writeError(c, agenttypes.NewInvalidArgument("sort", "Dataset sort is fixed"))
		return
	}
	page, err := agentapi.ParsePageQuery(values)
	if err != nil {
		writeError(c, err)
		return
	}
	if _, err := page.Offset(); err != nil {
		writeError(c, err)
		return
	}
	result, err := service.List(c.Request.Context(), query, page.Page(), page.PageSize())
	if err != nil {
		writeError(c, err)
		return
	}
	agentapi.WriteSuccess(c, http.StatusOK, "OK", result)
}

// upload streams at most one bounded file in memory, never invoking Gin's
// multipart temp-file storage or accepting object paths/remote URLs.
func upload(c *gin.Context, service *datasets.Service, id int64) {
	if c.Request.URL.RawQuery != "" || c.Request.URL.ForceQuery {
		writeError(c, agenttypes.NewInvalidArgument("query", "Upload does not accept query parameters"))
		return
	}
	key, err := agentapi.ReadIdempotencyKey(c)
	if err != nil {
		writeError(c, err)
		return
	}
	encodings := c.Request.Header.Values("Content-Encoding")
	if len(encodings) > 1 || len(encodings) == 1 && encodings[0] != "" && !strings.EqualFold(encodings[0], "identity") {
		writeError(c, agenttypes.NewInvalidArgument("content_encoding", "Content encoding must be identity"))
		return
	}
	c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, datasets.MaxFileBytes+64*1024)
	reader, err := c.Request.MultipartReader()
	if err != nil {
		writeError(c, agenttypes.NewInvalidArgument("body", "A multipart file upload is required"))
		return
	}
	var data []byte
	var filename string
	var revision int64
	seen := make(map[string]bool)
	for {
		part, err := reader.NextPart()
		if err == io.EOF {
			break
		}
		if err != nil {
			writeError(c, agenttypes.NewInvalidArgument("body", "The multipart upload is invalid or exceeds the size limit"))
			return
		}
		name := part.FormName()
		if seen[name] || name != "file" && name != "expected_revision" {
			_ = part.Close()
			writeError(c, agenttypes.NewInvalidArgument("body", "Upload requires exactly one file and one expected_revision"))
			return
		}
		seen[name] = true
		if name == "expected_revision" {
			value, err := io.ReadAll(io.LimitReader(part, 32))
			_ = part.Close()
			if err != nil || len(value) > 19 {
				writeError(c, agenttypes.NewInvalidArgument("expected_revision", "Expected revision must be a positive safe integer"))
				return
			}
			revision, err = agentapi.ParseJSONRevision(value)
			if err != nil {
				writeError(c, err)
				return
			}
			continue
		}
		_, parameters, err := mime.ParseMediaType(part.Header.Get("Content-Disposition"))
		if err != nil {
			_ = part.Close()
			writeError(c, agenttypes.NewInvalidArgument("file", "The file name is invalid"))
			return
		}
		filename = parameters["filename"]
		data, err = io.ReadAll(io.LimitReader(part, datasets.MaxFileBytes+1))
		_ = part.Close()
		if len(data) > datasets.MaxFileBytes {
			writeError(c, &datasets.Error{Status: 413, Code: "DS_FILE_TOO_LARGE", Message: "The file must be at most 2 MiB"})
			return
		}
		if err != nil {
			writeError(c, agenttypes.NewInvalidArgument("file", "The file could not be read"))
			return
		}
	}
	if !seen["file"] || !seen["expected_revision"] {
		writeError(c, agenttypes.NewInvalidArgument("body", "Upload requires one file and one expected_revision"))
		return
	}
	file, err := datasets.ParseFile(filename, data)
	if err != nil {
		writeError(c, err)
		return
	}
	result, err := service.Upload(c.Request.Context(), id, revision, file, key)
	if err != nil {
		writeError(c, err)
		return
	}
	agentapi.WriteSuccess(c, http.StatusCreated, "OK", result)
}

func writeError(c *gin.Context, err error) {
	var problem *datasets.Error
	if errors.As(err, &problem) {
		c.Header("Cache-Control", "no-store")
		payload := gin.H{"success": false, "code": problem.Code, "message": problem.Message, "request_id": agentapi.RequestID(c), "data": gin.H{"field_errors": []any{}, "retryable": false}}
		encoded, encodeErr := common.Marshal(payload)
		if encodeErr != nil {
			agentapi.WriteError(c, encodeErr)
			return
		}
		c.Abort()
		c.Data(problem.Status, "application/json; charset=utf-8", encoded)
		return
	}
	if errors.Is(err, gorm.ErrRecordNotFound) {
		err = agenttypes.NewError(agenttypes.ResourceNotFound, nil)
	}
	agentapi.WriteError(c, err)
}
