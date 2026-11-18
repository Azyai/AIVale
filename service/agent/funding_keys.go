package agent

import (
	"context"
	"math"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
	agenttypes "github.com/QuantumNous/new-api/types/agent"
	"gorm.io/gorm"
)

type FundingKeyOption struct {
	ID        string `json:"id"`
	Name      string `json:"name"`
	Available bool   `json:"available"`
	Reason    string `json:"reason"`
}

type FundingKeyPage struct {
	Items    []FundingKeyOption `json:"items"`
	Total    int64              `json:"total"`
	Page     int64              `json:"page"`
	PageSize int                `json:"page_size"`
	Personal bool               `json:"personal"`
}

// An omitted purpose retains background Agent funding restrictions. Relay
// availability describes only token state; actual relay authorizes its IP,
// group/model policy and resolves the user's normal funding preference.
func ListFundingKeys(ctx context.Context, db *gorm.DB, identity model.AuthSessionIdentity, workspaceID int64, page agenttypes.PageQuery, query, purpose string) (*FundingKeyPage, error) {
	access, err := AuthorizeWorkspace(ctx, db, identity, workspaceID, AgentRead)
	if err != nil {
		return nil, err
	}
	if purpose != "" && purpose != "relay" {
		return nil, agenttypes.NewInvalidArgument("purpose", "Invalid key directory purpose")
	}
	offset, err := page.Offset()
	if err != nil || offset > math.MaxInt || !utf8.ValidString(query) || len(query) > 512 || strings.ContainsRune(query, 0) {
		return nil, agenttypes.NewInvalidArgument("query", "Invalid key directory filter")
	}
	db = db.WithContext(ctx)
	rows, total, err := model.ReadAgentFundingKeys(db, access.UserID, 0, strings.TrimSpace(query), int(offset), page.PageSize())
	if err != nil {
		return nil, agenttypes.NewError(agenttypes.InternalError, err)
	}
	var balance struct{ Quota int64 }
	now := time.Now().Unix()
	if purpose == "" {
		funding := db.Table("users").Where("id = ? AND deleted_at IS NULL", access.UserID)
		if err := funding.Select("quota").Take(&balance).Error; err != nil {
			return nil, agenttypes.NewError(agenttypes.InternalError, err)
		}
	}
	result := &FundingKeyPage{Items: make([]FundingKeyOption, 0, len(rows)), Total: total, Page: page.Page(), PageSize: page.PageSize(), Personal: true}
	for _, row := range rows {
		reason := ""
		switch {
		case row.Status != common.TokenStatusEnabled:
			reason = "disabled"
		case row.ExpiredTime != -1 && row.ExpiredTime <= now:
			reason = "expired"
		case !row.UnlimitedQuota && row.RemainQuota <= 0:
			reason = "exhausted"
		case purpose == "" && (row.Group == "auto" || strings.TrimSpace(row.AutoGroups) != "" || row.AllowIPs != nil && strings.TrimSpace(*row.AllowIPs) != ""):
			reason = "unsupported_policy"
		case purpose == "" && balance.Quota <= 0:
			reason = "wallet_empty"
		}
		result.Items = append(result.Items, FundingKeyOption{ID: strconv.FormatInt(row.ID, 10), Name: row.Name, Available: reason == "", Reason: reason})
	}
	current, err := AuthorizeWorkspace(ctx, db, identity, workspaceID, AgentRead)
	if err != nil {
		return nil, err
	}
	if current.Scope != access.Scope || current.UserID != access.UserID {
		return nil, agenttypes.NewError(agenttypes.ResourceNotFound, nil)
	}
	return result, nil
}
