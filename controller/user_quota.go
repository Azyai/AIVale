package controller

import (
	"errors"
	"maps"
	"net/http"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/model"
	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
)

func manageUserQuota(c *gin.Context, req ManageRequest) {
	action := "generic"
	params := model.AuditFields{
		"target_user_id":  req.Id,
		"mode":            req.Mode,
		"requested_quota": req.Value,
		"is_transfer":     c.GetInt("role") == common.RoleAdminUser,
	}
	switch req.Mode {
	case "add":
		action = "user.quota_add"
	case "subtract":
		action = "user.quota_subtract"
	case "override":
		action = "user.quota_override"
	default:
		params["action"] = "add_quota"
		params["method"] = c.Request.Method
		params["route"] = c.FullPath()
	}
	success := false
	defer func() {
		content := auditContentEN(action, params)
		if !success {
			// Failed requests have no committed balance changes to render.
			content = "Failed user quota adjustment"
		}
		model.RecordOperationAuditLog(c.GetInt("id"), c.GetInt("role"), content, c.ClientIP(), action, params,
			auditOperatorInfo(c), &model.AuditRequestInfo{
				Method: c.Request.Method, Route: c.FullPath(), Status: c.Writer.Status(), Success: success,
			}, c)
		markAuditLogged(c)
	}()

	receipt, err := model.AllocateUserQuota(c.GetInt("id"), req.Id, req.Mode, req.Value, req.RequestID)
	if err != nil {
		switch {
		case errors.Is(err, model.ErrInvalidUserQuotaAdjustment):
			params["failure_reason"] = "invalid_parameters"
			if (req.Mode == "add" || req.Mode == "subtract") && req.Value <= 0 {
				common.ApiErrorI18n(c, i18n.MsgUserQuotaChangeZero)
			} else {
				common.ApiErrorI18n(c, i18n.MsgInvalidParams)
			}
		case errors.Is(err, model.ErrUserQuotaPermission), errors.Is(err, model.ErrAccountManagementDenied):
			params["failure_reason"] = "permission_denied"
			c.JSON(http.StatusForbidden, gin.H{"success": false, "message": model.ErrAccountManagementDenied.Error()})
		case errors.Is(err, model.ErrQuotaTransferConflict):
			params["failure_reason"] = "idempotency_conflict"
			c.JSON(http.StatusConflict, gin.H{"success": false, "message": err.Error()})
		case errors.Is(err, model.ErrQuotaTransferInsufficient), errors.Is(err, model.ErrQuotaReclaimInsufficient), errors.Is(err, model.ErrQuotaTransferRequestID):
			params["failure_reason"] = "invalid_transfer"
			c.JSON(http.StatusBadRequest, gin.H{"success": false, "message": err.Error()})
		case errors.Is(err, gorm.ErrRecordNotFound):
			params["failure_reason"] = "target_not_found"
			common.ApiErrorI18n(c, i18n.MsgUserNotExists)
		case errors.Is(err, model.ErrWalletQuotaLimitExceeded):
			params["failure_reason"] = "quota_limit_exceeded"
			common.ApiError(c, err)
		default:
			params["failure_reason"] = "database_error"
			common.SysError("wallet allocation failed: " + err.Error())
			c.JSON(http.StatusInternalServerError, gin.H{"success": false, "message": "资金操作暂时不可用，请保留原请求编号重试"})
		}
		return
	}

	params["from"] = receipt.TargetBefore
	params["to"] = receipt.TargetAfter
	params["transfer_id"] = receipt.ID
	params["source_user_id"] = receipt.OperatorUserID
	params["source_from"] = receipt.SourceBefore
	params["source_to"] = receipt.SourceAfter
	params["is_transfer"] = receipt.IsTransfer
	params["replayed"] = receipt.Replayed
	if req.Mode != "override" {
		params["quota"] = req.Value
	}
	success = true
	operation := model.AuditOperation{Action: action, Params: params}
	if !receipt.Replayed {
		// The target's usage log is public to that account. Keep the operator's
		// wallet totals private in either direction of the transfer.
		recipientParams := maps.Clone(params)
		delete(recipientParams, "source_from")
		delete(recipientParams, "source_to")
		recipientOperation := model.AuditOperation{Action: action, Params: recipientParams}
		model.RecordLogWithAdminInfo(receipt.TargetUserID, model.LogTypeTopup,
			auditContentEN(action, recipientParams), auditOperatorInfo(c), &recipientOperation, c)
		if receipt.IsTransfer {
			content := "Wallet allocation to a subordinate account"
			if receipt.Mode == "subtract" {
				content = "Wallet recovery from a subordinate account"
			}
			model.RecordLogWithAdminInfo(receipt.OperatorUserID, model.LogTypeManage,
				content, auditOperatorInfo(c), &operation, c)
		}
	}
	c.JSON(http.StatusOK, gin.H{"success": true, "message": "", "data": receipt})
}

func GetQuotaTransfers(c *gin.Context) {
	getQuotaTransfers(c, c.GetInt("role"))
}

func GetSelfQuotaTransfers(c *gin.Context) {
	getQuotaTransfers(c, common.RoleCommonUser)
}

func getQuotaTransfers(c *gin.Context, viewerRole int) {
	page := common.GetPageQuery(c)
	transfers, total, err := model.GetUserQuotaTransfers(c.GetInt("id"), viewerRole, page)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	page.SetTotal(int(total))
	type transferView struct {
		model.UserQuotaTransfer
		SourceBefore *int `json:"source_before,omitempty"`
		SourceAfter  *int `json:"source_after,omitempty"`
	}
	items := make([]transferView, 0, len(transfers))
	for _, transfer := range transfers {
		view := transferView{UserQuotaTransfer: transfer}
		if viewerRole == common.RoleRootUser || transfer.OperatorUserID == c.GetInt("id") {
			view.SourceBefore, view.SourceAfter = &view.UserQuotaTransfer.SourceBefore, &view.UserQuotaTransfer.SourceAfter
		}
		items = append(items, view)
	}
	page.SetItems(items)
	common.ApiSuccess(c, page)
}
