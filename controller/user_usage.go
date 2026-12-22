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
