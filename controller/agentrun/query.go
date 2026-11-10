package agentrun

import (
	"net/http"
	"net/url"
	"strconv"

	rundto "github.com/QuantumNous/new-api/dto/agentrun"
	"github.com/QuantumNous/new-api/pkg/agentapi"
	"github.com/QuantumNous/new-api/service/agentrun/application"
	agenttypes "github.com/QuantumNous/new-api/types/agent"
	"github.com/gin-gonic/gin"
)

type QueryRepositoryBinder func(*gin.Context) (application.RunQueryRepository, error)
type QueryHandlers struct{ bind QueryRepositoryBinder }

func NewQueryHandlers(bind QueryRepositoryBinder) *QueryHandlers { return &QueryHandlers{bind: bind} }

func (handlers *QueryHandlers) List(c *gin.Context) {
	defer agentapi.Recover(c)
	agentapi.RequestID(c)
	workspaceID, err := workspaceReference(c, true)
	if err != nil {
		agentapi.WriteError(c, err)
		return
	}
	query, err := readRunListQuery(c)
	if err != nil {
		agentapi.WriteError(c, err)
		return
	}
	repository, err := handlers.repository(c)
	if err != nil {
		agentapi.WriteError(c, err)
		return
	}
	page, err := application.ListRuns(c.Request.Context(), workspaceID, query, repository)
	if err != nil {
		agentapi.WriteError(c, err)
		return
	}
	items := make([]rundto.RunSummary, len(page.Items))
	for index, item := range page.Items {
		items[index] = runSummaryDTO(item)
	}
	agentapi.WriteSuccess(c, http.StatusOK, "OK", agenttypes.Page[rundto.RunSummary]{Items: items, Total: page.Total, Page: page.Page, PageSize: page.PageSize})
}

func (handlers *QueryHandlers) Detail(c *gin.Context) {
	defer agentapi.Recover(c)
	agentapi.RequestID(c)
	workspaceID, runID, err := runReference(c)
	if err != nil {
		agentapi.WriteError(c, err)
		return
	}
	if c.Request.URL.RawQuery != "" || c.Request.URL.ForceQuery {
		agentapi.WriteError(c, invalidQuery())
		return
	}
	repository, err := handlers.repository(c)
	if err != nil {
		agentapi.WriteError(c, err)
		return
	}
	detail, err := application.GetRun(c.Request.Context(), workspaceID, runID, repository)
	if err != nil {
		agentapi.WriteError(c, err)
		return
	}
	response := rundto.RunDetail{
		RunSummary: runSummaryDTO(detail.RunSummary), CallerTokenID: decimalPointer(detail.CallerTokenID), FundingTokenID: decimalPointer(detail.FundingTokenID),
		Limits:    rundto.RunLimits{MaxSteps: detail.Limits.MaxSteps, MaxModelCalls: detail.Limits.MaxModelCalls, MaxToolCalls: detail.Limits.MaxToolCalls, TimeoutSeconds: detail.Limits.TimeoutSeconds, MaxCostQuota: decimal(detail.Limits.MaxCostQuota)},
		QuotaUnit: "platform_quota", ConsumedQuota: decimalPointer(detail.ConsumedQuota), ReservedQuota: decimalPointer(detail.ReservedQuota),
		ContentAllowed: detail.ContentAllowed, UsageAllowed: detail.UsageAllowed,
	}
	if detail.ResultText != nil {
		response.Result = &rundto.RunResult{Text: *detail.ResultText}
	}
	agentapi.WriteSuccess(c, http.StatusOK, "OK", response)
}

func (handlers *QueryHandlers) repository(c *gin.Context) (application.RunQueryRepository, error) {
	if handlers == nil || handlers.bind == nil {
		return nil, agenttypes.NewError(agenttypes.InternalError, nil)
	}
	repository, err := handlers.bind(c)
	if err == nil && repository == nil {
		err = agenttypes.NewError(agenttypes.InternalError, nil)
	}
	return repository, err
}

func runSummaryDTO(run application.RunSummary) rundto.RunSummary {
	return rundto.RunSummary{
		ID: decimal(run.ID), WorkspaceID: decimal(run.WorkspaceID), AgentID: decimal(run.AgentID), AgentVersionID: decimal(run.AgentVersionID), CreatedBy: decimal(run.CreatedBy),
		Status: run.Status, Mode: run.Mode, UsageState: run.UsageState, CreatedAt: run.CreatedAt, StartedAt: run.StartedAt, FinishedAt: run.FinishedAt,
		StepCount: run.StepCount, ModelCallCount: run.ModelCallCount, ToolCallCount: run.ToolCallCount, ErrorCode: run.ErrorCode,
	}
}

func workspaceReference(c *gin.Context, required bool) (int64, error) {
	value := c.Param("workspace_id")
	if value == "" && !required {
		return 0, nil
	}
	return agentapi.ParseID(value)
}

func runReference(c *gin.Context) (int64, int64, error) {
	workspaceID, err := workspaceReference(c, false)
	if err != nil {
		return 0, 0, err
	}
	runID, err := agentapi.ParseID(c.Param("run_id"))
	return workspaceID, runID, err
}

func readRunListQuery(c *gin.Context) (application.RunListQuery, error) {
	values, err := url.ParseQuery(c.Request.URL.RawQuery)
	if err != nil || c.Request.URL.ForceQuery && c.Request.URL.RawQuery == "" {
		return application.RunListQuery{}, invalidQuery()
	}
	query := application.RunListQuery{}
	for key, target := range map[string]**int64{"agent_id": &query.AgentID, "user_id": &query.UserID, "from": &query.From, "to": &query.To} {
		entries, provided := values[key]
		if !provided {
			continue
		}
		if len(entries) != 1 {
			return application.RunListQuery{}, invalidQuery()
		}
		var number int64
		if (key == "from" || key == "to") && entries[0] == "0" {
			number = 0
		} else {
			number, err = agentapi.ParseID(entries[0])
			if err != nil {
				return application.RunListQuery{}, invalidQuery()
			}
		}
		if (key == "from" || key == "to") && number > agenttypes.MaxSafeInteger {
			return application.RunListQuery{}, invalidQuery()
		}
		*target = &number
		delete(values, key)
	}
	for key, target := range map[string]*string{"status": &query.Status, "mode": &query.Mode} {
		entries, provided := values[key]
		if !provided {
			continue
		}
		if len(entries) != 1 || entries[0] == "" || len(entries[0]) > 32 {
			return application.RunListQuery{}, invalidQuery()
		}
		*target = entries[0]
		delete(values, key)
	}
	query.Page, err = agentapi.ParsePageQuery(values)
	return query, err
}

func decimal(value int64) string { return strconv.FormatInt(value, 10) }
func decimalPointer(value *int64) *string {
	if value == nil {
		return nil
	}
	result := decimal(*value)
	return &result
}
func invalidQuery() error {
	return agenttypes.NewInvalidArgument("query", "Query parameters are invalid or unsupported")
}

func runLinks(workspaceID, runID int64) rundto.RunLinks {
	path := "/v1/agent-runs/" + decimal(runID)
	if workspaceID > 0 {
		path = "/api/agent-platform/workspaces/" + decimal(workspaceID) + "/runs/" + decimal(runID)
	}
	return rundto.RunLinks{Run: path, Events: path + "/events"}
}
