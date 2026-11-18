package agentmcp

import (
	"net/http"
	"net/url"
	"strconv"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/middleware"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/pkg/agentapi"
	"github.com/QuantumNous/new-api/service/agentmcp/application"
	agenttypes "github.com/QuantumNous/new-api/types/agent"
	"github.com/gin-gonic/gin"
)

type Handlers struct {
	bind func(model.AuthSessionIdentity) *application.Service
}

func New(bind func(model.AuthSessionIdentity) *application.Service) Handlers {
	return Handlers{bind: bind}
}

type connectionDTO struct {
	ID                string  `json:"id"`
	Name              string  `json:"name"`
	EndpointURL       string  `json:"endpoint_url"`
	Transport         string  `json:"transport"`
	AuthMode          string  `json:"auth_mode"`
	CredentialID      *string `json:"credential_id"`
	Status            string  `json:"status"`
	Revision          int64   `json:"revision"`
	DiscoveryRevision int64   `json:"discovery_revision"`
	PolicyEpoch       int64   `json:"policy_epoch"`
	ProtocolVersion   *string `json:"protocol_version"`
	LastCheckedAt     *int64  `json:"last_checked_at"`
	LastErrorCode     *string `json:"last_error_code"`
	CreatedAt         int64   `json:"created_at"`
	UpdatedAt         int64   `json:"updated_at"`
}

func connectionData(row agenttypes.MCPConnection) connectionDTO {
	var credentialID *string
	if row.CredentialID != nil {
		value := strconv.FormatInt(*row.CredentialID, 10)
		credentialID = &value
	}
	return connectionDTO{ID: strconv.FormatInt(row.ID, 10), Name: row.Name, EndpointURL: row.EndpointURL, Transport: "http", AuthMode: row.AuthMode, CredentialID: credentialID,
		Status: row.Status, Revision: row.Revision, DiscoveryRevision: row.DiscoveryRevision, PolicyEpoch: row.PolicyEpoch, ProtocolVersion: row.ProtocolVersion, LastCheckedAt: row.LastCheckedAt, LastErrorCode: row.LastErrorCode, CreatedAt: row.CreatedAt, UpdatedAt: row.UpdatedAt}
}

type toolSummary struct {
	ID                string  `json:"id"`
	ConnectionID      string  `json:"connection_id"`
	Name              string  `json:"name"`
	Title             *string `json:"title"`
	Description       string  `json:"description"`
	SchemaHash        string  `json:"schema_hash"`
	RiskLevel         string  `json:"risk_level"`
	ApprovalPolicy    string  `json:"approval_policy"`
	Enabled           bool    `json:"enabled"`
	Present           bool    `json:"present"`
	Revision          int64   `json:"revision"`
	DiscoveryRevision int64   `json:"discovery_revision"`
}

type toolDTO struct {
	toolSummary
	InputSchema  common.RawMessage `json:"input_schema"`
	OutputSchema common.RawMessage `json:"output_schema"`
	Annotations  common.RawMessage `json:"annotations"`
}

func toolData(row agenttypes.MCPTool) toolDTO {
	return toolDTO{toolSummary: toolSummary{ID: strconv.FormatInt(row.ID, 10), ConnectionID: strconv.FormatInt(row.ConnectionID, 10), Name: row.Name, Title: row.Title, Description: row.Description, SchemaHash: row.SchemaHash, RiskLevel: row.RiskLevel, ApprovalPolicy: row.ApprovalPolicy, Enabled: row.Enabled, Present: row.Present, Revision: row.Revision, DiscoveryRevision: row.DiscoveryRevision}, InputSchema: common.RawMessage(row.InputSchema), OutputSchema: common.RawMessage(row.OutputSchema), Annotations: common.RawMessage(row.Annotations)}
}

func (handler Handlers) scope(c *gin.Context, connection bool) (*application.Service, int64, int64, error) {
	verified, ok := middleware.GetAgentWorkspaceReadIdentity(c)
	actual, authenticated := middleware.GetAuthIdentity(c)
	if !ok || !authenticated || verified != actual || handler.bind == nil {
		return nil, 0, 0, agenttypes.NewError(agenttypes.AuthRequired, nil)
	}
	workspaceID, err := agentapi.ParseID(c.Param("workspace_id"))
	if err != nil {
		return nil, 0, 0, err
	}
	var connectionID int64
	if connection {
		connectionID, err = agentapi.ParseID(c.Param("connection_id"))
	}
	return handler.bind(actual), workspaceID, connectionID, err
}

func (handler Handlers) List(c *gin.Context) {
	service, workspaceID, _, err := handler.scope(c, false)
	if err != nil {
		agentapi.WriteError(c, err)
		return
	}
	after, limit, err := readPage(c)
	if err != nil {
		agentapi.WriteError(c, err)
		return
	}
	items := []connectionDTO{}
	err = service.Read(c.Request.Context(), workspaceID, func(tx application.CatalogTransaction) error {
		rows, err := tx.Connections(after, limit)
		for _, row := range rows {
			items = append(items, connectionData(row))
		}
		return err
	})
	if err != nil {
		agentapi.WriteError(c, err)
		return
	}
	var next *string
	if len(items) == limit {
		value := items[len(items)-1].ID
		next = &value
	}
	agentapi.WriteSuccess(c, http.StatusOK, "OK", struct {
		Items       []connectionDTO `json:"items"`
		NextAfterID *string         `json:"next_after_id"`
	}{items, next})
}

func readPage(c *gin.Context) (int64, int, error) {
	query, err := url.ParseQuery(c.Request.URL.RawQuery)
	if err != nil || c.Request.URL.ForceQuery {
		return 0, 0, agenttypes.NewInvalidArgument("query", "Query encoding is invalid")
	}
	after, limit := int64(0), 20
	for key, values := range query {
		if len(values) != 1 || (key != "after_id" && key != "limit") {
			return 0, 0, agenttypes.NewInvalidArgument("query", "Unsupported or repeated pagination field")
		}
		value, parseErr := agentapi.ParseID(values[0])
		if parseErr != nil || key == "limit" && value > 100 {
			return 0, 0, agenttypes.NewInvalidArgument("query", "Pagination is invalid")
		}
		if key == "after_id" {
			after = value
		} else {
			limit = int(value)
		}
	}
	return after, limit, nil
}

func (handler Handlers) Detail(c *gin.Context) {
	service, workspaceID, connectionID, err := handler.scope(c, true)
	if err != nil {
		agentapi.WriteError(c, err)
		return
	}
	if c.Request.URL.RawQuery != "" || c.Request.URL.ForceQuery {
		agentapi.WriteError(c, agenttypes.NewInvalidArgument("query", "This operation does not accept query parameters"))
		return
	}
	var row agenttypes.MCPConnection
	err = service.Read(c.Request.Context(), workspaceID, func(tx application.CatalogTransaction) error {
		var err error
		row, err = tx.Connection(connectionID)
		return err
	})
	if err != nil {
		agentapi.WriteError(c, err)
		return
	}
	agentapi.WriteSuccess(c, http.StatusOK, "OK", connectionData(row))
}

func connectionConfig(fields map[string]common.RawMessage, config agenttypes.MCPConnectionConfig, create bool) (agenttypes.MCPConnectionConfig, error) {
	for _, field := range []struct {
		name   string
		target *string
	}{{"name", &config.Name}, {"endpoint_url", &config.EndpointURL}, {"auth_mode", &config.AuthMode}} {
		if raw, exists := fields[field.name]; exists || create {
			if common.Unmarshal(raw, field.target) != nil {
				return config, agenttypes.NewInvalidArgument(field.name, "A JSON string is required")
			}
		}
	}
	if raw, exists := fields["transport"]; exists || create {
		var transport string
		if common.Unmarshal(raw, &transport) != nil || transport != "http" {
			return config, agenttypes.NewInvalidArgument("transport", "Only remote HTTP transport is supported")
		}
	}
	if raw, exists := fields["credential_id"]; exists {
		var text string
		if common.Unmarshal(raw, &text) != nil {
			return config, agenttypes.NewInvalidArgument("credential_id", "Credential ID must be a decimal string")
		}
		value, err := agentapi.ParseID(text)
		if err != nil {
			return config, err
		}
		config.CredentialID = &value
	}
	if config.AuthMode == "none" {
		if _, exists := fields["credential_id"]; exists {
			return config, agenttypes.NewInvalidArgument("credential_id", "Unauthenticated connections must omit credential ID")
		}
		config.CredentialID = nil
	}
	return config, nil
}

func (handler Handlers) Create(c *gin.Context) {
	service, workspaceID, _, err := handler.scope(c, false)
	if err != nil {
		agentapi.WriteError(c, err)
		return
	}
	c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, 8*1024)
	fields, err := agentapi.ReadJSONObject(c, "name", "endpoint_url", "transport", "auth_mode", "credential_id")
	if err != nil {
		agentapi.WriteError(c, err)
		return
	}
	config, err := connectionConfig(fields, agenttypes.MCPConnectionConfig{}, true)
	if err != nil {
		agentapi.WriteError(c, err)
		return
	}
	key, err := agentapi.ReadIdempotencyKey(c)
	if err != nil {
		agentapi.WriteError(c, err)
		return
	}
	row, err := service.Create(c.Request.Context(), workspaceID, config, key, agentapi.RequestID(c))
	if err != nil {
		agentapi.WriteError(c, err)
		return
	}
	agentapi.WriteSuccess(c, http.StatusCreated, "OK", connectionData(row))
}

func (handler Handlers) Update(c *gin.Context) {
	service, workspaceID, connectionID, err := handler.scope(c, true)
	if err != nil {
		agentapi.WriteError(c, err)
		return
	}
	c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, 8*1024)
	fields, err := agentapi.ReadJSONObject(c, "name", "endpoint_url", "transport", "auth_mode", "credential_id", "expected_revision")
	if err != nil {
		agentapi.WriteError(c, err)
		return
	}
	revision, err := agentapi.ParseJSONRevision(fields["expected_revision"])
	if err != nil {
		agentapi.WriteError(c, err)
		return
	}
	if len(fields) < 2 {
		agentapi.WriteError(c, agenttypes.NewInvalidArgument("body", "At least one configuration field is required"))
		return
	}
	var row agenttypes.MCPConnection
	err = service.Write(c.Request.Context(), workspaceID, agentapi.RequestID(c), func(tx application.CatalogTransaction) error {
		current, err := tx.Connection(connectionID)
		if err != nil {
			return err
		}
		config, err := connectionConfig(fields, current.MCPConnectionConfig, false)
		if err != nil {
			return err
		}
		if err := service.Validate(config.EndpointURL); err != nil {
			return err
		}
		row, err = tx.Update(connectionID, revision, config)
		return err
	})
	if err != nil {
		agentapi.WriteError(c, err)
		return
	}
	agentapi.WriteSuccess(c, http.StatusOK, "OK", connectionData(row))
}

func (handler Handlers) Test(c *gin.Context)     { handler.probe(c, false) }
func (handler Handlers) Discover(c *gin.Context) { handler.probe(c, true) }

func (handler Handlers) probe(c *gin.Context, discover bool) {
	service, workspaceID, connectionID, err := handler.scope(c, true)
	if err != nil {
		agentapi.WriteError(c, err)
		return
	}
	c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, 1024)
	fields, err := agentapi.ReadJSONObject(c, "expected_revision")
	if err != nil {
		agentapi.WriteError(c, err)
		return
	}
	revision, err := agentapi.ParseJSONRevision(fields["expected_revision"])
	if err != nil {
		agentapi.WriteError(c, err)
		return
	}
	key := ""
	if discover {
		key, err = agentapi.ReadIdempotencyKey(c)
		if err != nil {
			agentapi.WriteError(c, err)
			return
		}
	}
	probe, result, err := service.Probe(c.Request.Context(), workspaceID, connectionID, revision, discover, key, agentapi.RequestID(c))
	if err != nil {
		agentapi.WriteError(c, err)
		return
	}
	if !discover {
		agentapi.WriteSuccess(c, http.StatusOK, "OK", struct {
			Connection      connectionDTO     `json:"connection"`
			ProtocolVersion string            `json:"protocol_version"`
			Capabilities    common.RawMessage `json:"capabilities"`
		}{connectionData(probe.Connection), probe.ProtocolVersion, common.RawMessage(probe.Capabilities)})
		return
	}
	agentapi.WriteSuccess(c, http.StatusOK, "OK", struct {
		ConnectionID      string `json:"connection_id"`
		Revision          int64  `json:"revision"`
		DiscoveryRevision int64  `json:"discovery_revision"`
		Added             int    `json:"added"`
		Changed           int    `json:"changed"`
		Removed           int    `json:"removed"`
		Unchanged         int    `json:"unchanged"`
		RequiresReview    bool   `json:"requires_review"`
	}{strconv.FormatInt(result.ConnectionID, 10), result.Revision, result.DiscoveryRevision, result.Added, result.Changed, result.Removed, result.Unchanged, result.RequiresReview})
}

func (handler Handlers) Tools(c *gin.Context) {
	service, workspaceID, connectionID, err := handler.scope(c, true)
	if err != nil {
		agentapi.WriteError(c, err)
		return
	}
	after, limit, err := readPage(c)
	if err != nil {
		agentapi.WriteError(c, err)
		return
	}
	items := []toolSummary{}
	err = service.Read(c.Request.Context(), workspaceID, func(tx application.CatalogTransaction) error {
		rows, err := tx.Tools(connectionID)
		if err != nil {
			return err
		}
		for _, row := range rows {
			if row.ID > after && len(items) < limit {
				items = append(items, toolData(row).toolSummary)
			}
		}
		return nil
	})
	if err != nil {
		agentapi.WriteError(c, err)
		return
	}
	var next *string
	if len(items) == limit {
		value := items[len(items)-1].ID
		next = &value
	}
	agentapi.WriteSuccess(c, http.StatusOK, "OK", struct {
		Items       []toolSummary `json:"items"`
		NextAfterID *string       `json:"next_after_id"`
	}{items, next})
}

func (handler Handlers) ToolDetail(c *gin.Context) {
	service, workspaceID, connectionID, err := handler.scope(c, true)
	if err != nil {
		agentapi.WriteError(c, err)
		return
	}
	toolID, err := agentapi.ParseID(c.Param("tool_id"))
	if err != nil {
		agentapi.WriteError(c, err)
		return
	}
	if c.Request.URL.RawQuery != "" || c.Request.URL.ForceQuery {
		agentapi.WriteError(c, agenttypes.NewInvalidArgument("query", "This operation does not accept query parameters"))
		return
	}
	var result toolDTO
	err = service.Read(c.Request.Context(), workspaceID, func(tx application.CatalogTransaction) error {
		rows, err := tx.Tools(connectionID)
		if err != nil {
			return err
		}
		for _, row := range rows {
			if row.ID == toolID {
				result = toolData(row)
				return nil
			}
		}
		return agenttypes.NewError(agenttypes.ResourceNotFound, nil)
	})
	if err != nil {
		agentapi.WriteError(c, err)
		return
	}
	agentapi.WriteSuccess(c, http.StatusOK, "OK", result)
}

func (handler Handlers) Disable(c *gin.Context) {
	handler.setEnabled(c, false)
}

func (handler Handlers) Enable(c *gin.Context) {
	handler.setEnabled(c, true)
}

func (handler Handlers) setEnabled(c *gin.Context, enabled bool) {
	service, workspaceID, connectionID, err := handler.scope(c, true)
	if err != nil {
		agentapi.WriteError(c, err)
		return
	}
	c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, 1024)
	fields, err := agentapi.ReadJSONObject(c, "expected_revision")
	if err != nil {
		agentapi.WriteError(c, err)
		return
	}
	revision, err := agentapi.ParseJSONRevision(fields["expected_revision"])
	if err != nil {
		agentapi.WriteError(c, err)
		return
	}
	var row agenttypes.MCPConnection
	err = service.Write(c.Request.Context(), workspaceID, agentapi.RequestID(c), func(tx application.CatalogTransaction) error {
		var err error
		row, err = tx.SetEnabled(connectionID, revision, enabled)
		return err
	})
	if err != nil {
		agentapi.WriteError(c, err)
		return
	}
	agentapi.WriteSuccess(c, http.StatusOK, "OK", connectionData(row))
}
