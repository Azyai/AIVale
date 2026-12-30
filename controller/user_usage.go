package controller

import (
	"errors"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/service"
	"github.com/gin-gonic/gin"
)

// One request covers at most one page of the managed users table.
func parseUsageUserIDs(raw string) ([]int, bool) {
	const maxUsers = 100
	ids := make([]int, 0, maxUsers)
	seen := make(map[int]bool)
	for part := range strings.SplitSeq(raw, ",") {
		id, err := strconv.Atoi(part)
		if err != nil || id <= 0 || strconv.Itoa(id) != part || seen[id] || len(ids) >= maxUsers {
			return nil, false
		}
		ids = append(ids, id)
		seen[id] = true
	}
	return ids, len(ids) > 0
}

func GetManagedUserUsage(c *gin.Context) {
	now := time.Now()
	query, err := url.ParseQuery(c.Request.URL.RawQuery)
	period := query.Get("period")
	start, end, validPeriod := service.UserUsagePeriod(period, query.Get("date"), now)
	ids, validIDs := parseUsageUserIDs(query.Get("user_ids"))
	if err != nil || !validPeriod || !validIDs || len(query["period"]) > 1 || len(query["date"]) > 1 || len(query["user_ids"]) > 1 {
		c.JSON(http.StatusBadRequest, gin.H{"success": false, "message": common.TranslateMessage(c, i18n.MsgInvalidParams)})
		return
	}
	// Timestamps are in seconds. Include the current second but no future events.
	until := min(end.Unix(), now.Unix()+1)
	usage, err := model.GetManagedUserUsage(c.Request.Context(), c.GetInt("id"), c.GetInt("role"), ids, start.Unix(), until)
	if errors.Is(err, model.ErrAccountManagementDenied) {
		c.JSON(http.StatusForbidden, gin.H{"success": false, "message": common.TranslateMessage(c, i18n.MsgForbidden)})
		return
	}
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"success": false, "message": common.TranslateMessage(c, i18n.MsgDatabaseError)})
		return
	}
	common.OptionMapRWMutex.RLock()
	loggingEnabled := common.LogConsumeEnabled
	common.OptionMapRWMutex.RUnlock()
	common.ApiSuccess(c, gin.H{
		"period":          period,
		"start_date":      start.Format(time.DateOnly),
		"end_date":        end.AddDate(0, 0, -1).Format(time.DateOnly),
		"as_of_date":      now.In(start.Location()).Format(time.DateOnly),
		"current":         now.Before(end),
		"logging_enabled": loggingEnabled,
		"users":           usage,
	})
}

// Reject unknown or ambiguous filters so a malformed request cannot silently
// fall back to an all-users or all-history report.
func parseUserUsageReport(raw string, byOutput bool) (model.UserUsageReportFilter, bool) {
	filter := model.UserUsageReportFilter{ByOutput: byOutput}
	query, err := url.ParseQuery(raw)
	if err != nil {
		return filter, false
	}
	for key, values := range query {
		if len(values) != 1 || values[0] == "" {
			return filter, false
		}
		switch key {
		case "user_id":
			filter.UserID, err = strconv.Atoi(values[0])
			if err != nil || filter.UserID <= 0 || strconv.Itoa(filter.UserID) != values[0] {
				return filter, false
			}
		case "output_modality":
			filter.OutputModality = values[0]
		case "modality":
			filter.Modality = values[0]
		case "start_timestamp", "end_timestamp":
			// Parsed as a pair below.
		default:
			return filter, false
		}
	}
	if byOutput && !query.Has("start_timestamp") && !query.Has("end_timestamp") {
		filter.EndTimestamp = time.Now().Unix()
	} else {
		start, startErr := strconv.ParseUint(query.Get("start_timestamp"), 10, 63)
		end, endErr := strconv.ParseUint(query.Get("end_timestamp"), 10, 63)
		if startErr != nil || endErr != nil {
			return filter, false
		}
		filter.StartTimestamp, filter.EndTimestamp = int64(start), int64(end)
	}
	return filter, filter.Valid()
}

func GetUserUsageByOutput(c *gin.Context) {
	getUserUsageReport(c, true)
}

func GetUserUsageSummary(c *gin.Context) {
	getUserUsageReport(c, false)
}

// GetUserUsageByModality returns one total per modality. This endpoint
// intentionally has no caller-controlled time range, scope or cache bypass.
func GetUserUsageByModality(c *gin.Context) {
	if c.Request.URL.RawQuery != "" {
		c.JSON(http.StatusBadRequest, gin.H{"success": false, "message": common.TranslateMessage(c, i18n.MsgInvalidParams)})
		return
	}
	totals, asOf, err := service.GetManagedModalityUsage(c.Request.Context(), c.GetInt("id"), c.GetInt("role"))
	if errors.Is(err, model.ErrAccountManagementDenied) {
		c.JSON(http.StatusForbidden, gin.H{"success": false, "message": common.TranslateMessage(c, i18n.MsgForbidden)})
		return
	}
	if err != nil {
		c.Header("Retry-After", "5")
		c.JSON(http.StatusServiceUnavailable, gin.H{"success": false, "message": common.TranslateMessage(c, i18n.MsgRetryLater)})
		return
	}
	common.OptionMapRWMutex.RLock()
	enabled := common.LogConsumeEnabled
	common.OptionMapRWMutex.RUnlock()
	interval := int64(service.ModalityUsageInterval / time.Second)
	common.ApiSuccess(c, gin.H{
		"token_totals":             totals,
		"as_of":                    asOf,
		"refresh_interval_seconds": interval,
		"stale":                    time.Now().Unix()-asOf >= interval,
		"logging_enabled":          enabled,
	})
}

func getUserUsageReport(c *gin.Context, byOutput bool) {
	filter, ok := parseUserUsageReport(c.Request.URL.RawQuery, byOutput)
	if !ok {
		c.JSON(http.StatusBadRequest, gin.H{"success": false, "message": common.TranslateMessage(c, i18n.MsgInvalidParams)})
		return
	}
	users, err := model.GetUserUsageReport(c.Request.Context(), c.GetInt("id"), c.GetInt("role"), filter)
	if errors.Is(err, model.ErrAccountManagementDenied) {
		c.JSON(http.StatusForbidden, gin.H{"success": false, "message": common.TranslateMessage(c, i18n.MsgForbidden)})
		return
	}
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"success": false, "message": common.TranslateMessage(c, i18n.MsgDatabaseError)})
		return
	}
	common.OptionMapRWMutex.RLock()
	loggingEnabled, quotaPerUnit := common.LogConsumeEnabled, common.QuotaPerUnit
	common.OptionMapRWMutex.RUnlock()
	common.ApiSuccess(c, gin.H{
		"start_timestamp": filter.StartTimestamp,
		"end_timestamp":   filter.EndTimestamp,
		"logging_enabled": loggingEnabled,
		"quota_per_unit":  quotaPerUnit,
		"users":           users,
	})
}
