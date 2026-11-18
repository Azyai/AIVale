package agentcredential

import (
	"net/http"
	"net/url"
	"strconv"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/middleware"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/pkg/agentapi"
	"github.com/QuantumNous/new-api/service/agentcredential/application"
	agenttypes "github.com/QuantumNous/new-api/types/agent"
	"github.com/gin-gonic/gin"
)

type Handlers struct {
	bind func(model.AuthSessionIdentity) *application.Service
}

func New(bind func(model.AuthSessionIdentity) *application.Service) Handlers {
	return Handlers{bind: bind}
}

type metadataDTO struct {
	ID            string   `json:"id"`
	Name          string   `json:"name"`
	Kind          string   `json:"kind"`
	Status        string   `json:"status"`
	DisplayHint   string   `json:"display_hint"`
	Revision      int64    `json:"revision"`
	SecretVersion int64    `json:"secret_version"`
	AllowedHosts  []string `json:"allowed_hosts"`
	ExpiresAt     *int64   `json:"expires_at"`
	LastUsedAt    *int64   `json:"last_used_at"`
	CreatedAt     int64    `json:"created_at"`
	UpdatedAt     int64    `json:"updated_at"`
}

func dto(value application.Metadata) metadataDTO {
	return metadataDTO{ID: strconv.FormatInt(value.ID, 10), Name: value.Name, Kind: value.Kind, Status: value.Status, DisplayHint: value.DisplayHint,
		Revision: value.Revision, SecretVersion: value.SecretVersion, AllowedHosts: value.AllowedHosts, ExpiresAt: value.ExpiresAt, LastUsedAt: value.LastUsedAt,
		CreatedAt: value.CreatedAt, UpdatedAt: value.UpdatedAt}
}

func (handler Handlers) scope(c *gin.Context, withCredential bool) (*application.Service, int64, int64, error) {
	identity, verified := middleware.GetAgentWorkspaceReadIdentity(c)
	actual, authenticated := middleware.GetAuthIdentity(c)
	if !verified || !authenticated || identity != actual || handler.bind == nil {
		return nil, 0, 0, agenttypes.NewError(agenttypes.AuthRequired, nil)
	}
	workspaceID, err := agentapi.ParseID(c.Param("workspace_id"))
	if err != nil {
		return nil, 0, 0, err
	}
	var credentialID int64
	if withCredential {
		credentialID, err = agentapi.ParseID(c.Param("credential_id"))
		if err != nil {
			return nil, 0, 0, err
		}
	}
	return handler.bind(identity), workspaceID, credentialID, nil
}

func (handler Handlers) List(c *gin.Context) {
	service, workspaceID, _, err := handler.scope(c, false)
	if err != nil {
		agentapi.WriteError(c, err)
		return
	}
	values, err := url.ParseQuery(c.Request.URL.RawQuery)
	if err != nil {
		agentapi.WriteError(c, agenttypes.NewInvalidArgument("query", "Query encoding is invalid"))
		return
	}
	query := application.Query{Page: 1, PageSize: 20}
	for key, entries := range values {
		if len(entries) != 1 {
			agentapi.WriteError(c, agenttypes.NewInvalidArgument("query", "Query fields must be unique"))
			return
		}
		switch key {
		case "page", "page_size":
			value, parseErr := agentapi.ParseID(entries[0])
			if parseErr != nil || value > 1000000 {
				agentapi.WriteError(c, agenttypes.NewInvalidArgument("query", "Pagination is invalid"))
				return
			}
			if key == "page" {
				query.Page = int(value)
			} else {
				query.PageSize = int(value)
			}
		case "type":
			query.Kind = entries[0]
		case "status":
			query.Status = entries[0]
		default:
			agentapi.WriteError(c, agenttypes.NewInvalidArgument("query", "Unsupported credential query field"))
			return
		}
	}
	rows, total, err := service.List(c.Request.Context(), workspaceID, query)
	if err != nil {
		agentapi.WriteError(c, err)
		return
	}
	items := make([]metadataDTO, 0, len(rows))
	for _, row := range rows {
		items = append(items, dto(row))
	}
	agentapi.WriteSuccess(c, http.StatusOK, "OK", struct {
		Items    []metadataDTO `json:"items"`
		Total    int64         `json:"total"`
		Page     int           `json:"page"`
		PageSize int           `json:"page_size"`
	}{items, total, query.Page, query.PageSize})
}

func (handler Handlers) Create(c *gin.Context) {
	service, workspaceID, _, err := handler.scope(c, false)
	if err != nil {
		agentapi.WriteError(c, err)
		return
	}
	c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, 64*1024)
	fields, err := agentapi.ReadJSONObject(c, "name", "kind", "secret", "allowed_hosts", "expires_at")
	if err != nil {
		agentapi.WriteError(c, err)
		return
	}
	var input application.CreateInput
	var secret string
	for _, field := range []struct {
		name   string
		target any
	}{{"name", &input.Name}, {"kind", &input.Kind}, {"secret", &secret}, {"allowed_hosts", &input.AllowedHosts}} {
		if common.Unmarshal(fields[field.name], field.target) != nil {
			agentapi.WriteError(c, agenttypes.NewInvalidArgument(field.name, "The required field has an invalid JSON type"))
			return
		}
	}
	input.Secret = []byte(secret)
	defer clear(input.Secret)
	if raw, ok := fields["expires_at"]; ok {
		value, parseErr := agentapi.ParseJSONRevision(raw)
		if parseErr != nil {
			agentapi.WriteError(c, agenttypes.NewInvalidArgument("expires_at", "Expiry must be a positive safe JSON integer"))
			return
		}
		input.ExpiresAt = &value
	}
	input.IdempotencyKey, err = agentapi.ReadIdempotencyKey(c)
	if err != nil {
		agentapi.WriteError(c, err)
		return
	}
	result, err := service.Create(c.Request.Context(), workspaceID, input, agentapi.RequestID(c))
	if err != nil {
		agentapi.WriteError(c, err)
		return
	}
	c.Header("Idempotency-Key-Expires-At", strconv.FormatInt(result.IdempotencyExpiresAt, 10))
	agentapi.WriteSuccess(c, http.StatusCreated, "OK", dto(result.Metadata))
}

func (handler Handlers) Update(c *gin.Context) { handler.change(c, "credential.update") }
func (handler Handlers) Rotate(c *gin.Context) { handler.change(c, "credential.rotate") }
func (handler Handlers) Revoke(c *gin.Context) { handler.change(c, "credential.revoke") }

func (handler Handlers) change(c *gin.Context, operation string) {
	service, workspaceID, credentialID, err := handler.scope(c, true)
	if err != nil {
		agentapi.WriteError(c, err)
		return
	}
	allowed := []string{"expected_revision", "reason"}
	switch operation {
	case "credential.update":
		allowed = []string{"expected_revision", "name", "allowed_hosts"}
	case "credential.rotate":
		allowed = append(allowed, "new_secret")
	}
	c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, 64*1024)
	fields, err := agentapi.ReadJSONObject(c, allowed...)
	if err != nil {
		agentapi.WriteError(c, err)
		return
	}
	var input application.ChangeInput
	input.ExpectedRevision, err = agentapi.ParseJSONRevision(fields["expected_revision"])
	if err != nil {
		agentapi.WriteError(c, err)
		return
	}
	if raw, ok := fields["name"]; ok {
		var value string
		if common.Unmarshal(raw, &value) != nil {
			agentapi.WriteError(c, agenttypes.NewInvalidArgument("name", "Name must be a JSON string"))
			return
		}
		input.Name = &value
	}
	if raw, ok := fields["allowed_hosts"]; ok {
		var value []string
		if common.Unmarshal(raw, &value) != nil {
			agentapi.WriteError(c, agenttypes.NewInvalidArgument("allowed_hosts", "Hosts must be a JSON string array"))
			return
		}
		input.AllowedHosts = &value
	}
	if operation != "credential.update" && common.Unmarshal(fields["reason"], &input.Reason) != nil {
		agentapi.WriteError(c, agenttypes.NewInvalidArgument("reason", "Reason must be a JSON string"))
		return
	}
	if operation == "credential.rotate" {
		var secret string
		if common.Unmarshal(fields["new_secret"], &secret) != nil {
			agentapi.WriteError(c, agenttypes.NewInvalidArgument("new_secret", "Secret must be a JSON string"))
			return
		}
		input.Secret = []byte(secret)
		defer clear(input.Secret)
	}
	result, err := service.Change(c.Request.Context(), workspaceID, credentialID, operation, input, agentapi.RequestID(c))
	if err != nil {
		agentapi.WriteError(c, err)
		return
	}
	if operation == "credential.revoke" {
		// References are scoped by the same locked workspace transaction; an
		// unavailable/unknown connection store must never imply an empty impact.
		agentapi.WriteSuccess(c, http.StatusOK, "OK", struct {
			metadataDTO
			AffectedConnections []string `json:"affected_connections"`
		}{dto(result), result.AffectedConnections})
		return
	}
	agentapi.WriteSuccess(c, http.StatusOK, "OK", dto(result))
}
