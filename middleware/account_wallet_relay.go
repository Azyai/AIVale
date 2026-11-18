package middleware

import (
	"errors"
	"net/http"
	"strings"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/constant"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/setting/ratio_setting"
	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
	"gorm.io/gorm/logger"
)

// SetupAccountWalletContext binds a freshly read active account to its own
// wallet and group, without creating or looking up an API token. The caller
// MUST already have authenticated a dashboard session or a trusted broker
// identity; userID must never come directly from an HTTP parameter/header.
// Call before channel selection. Failure aborts the request and returns false.
func SetupAccountWalletContext(c *gin.Context, userID int) bool {
	common.SetContextKey(c, constant.ContextKeyAccountWallet, false)
	if userID <= 0 {
		abortWithOpenAiMessage(c, http.StatusUnauthorized, "An authenticated account is required")
		return false
	}
	var user model.User
	err := model.DB.Session(&gorm.Session{Context: c.Request.Context(), Logger: logger.Discard}).
		Select("id", "site_id", "username", "email", "quota", "status", "group", "setting", "auth_version").
		Where("id = ?", userID).Take(&user).Error
	if err != nil && !errors.Is(err, gorm.ErrRecordNotFound) {
		abortWithOpenAiMessage(c, http.StatusInternalServerError, "Unable to validate the account")
		return false
	}
	if err != nil || user.Status != common.UserStatusEnabled || !requestUserSiteMatches(c, user.SiteID) || model.CheckSiteEnabled(model.DB, user.SiteID) != nil {
		abortWithOpenAiMessage(c, http.StatusForbidden, "The account is unavailable")
		return false
	}
	if user.Group == "" || user.Group == "auto" || !ratio_setting.ContainsGroupRatio(user.Group) {
		abortWithOpenAiMessage(c, http.StatusForbidden, "The account model group is unavailable")
		return false
	}
	user.ToBaseUser().WriteContext(c)
	common.SetContextKey(c, constant.ContextKeyUserId, user.Id)
	common.SetContextKey(c, constant.ContextKeyUsingGroup, user.Group)
	settings := user.GetSetting()
	settings.BillingPreference = "wallet_only"
	common.SetContextKey(c, constant.ContextKeyUserSetting, settings)
	c.Set("team_id", 0)
	c.Set("token_name", "account-wallet")
	c.Set("token_quota", 0)
	common.SetContextKey(c, constant.ContextKeyTokenId, 0)
	common.SetContextKey(c, constant.ContextKeyTokenKey, "")
	common.SetContextKey(c, constant.ContextKeyTokenUnlimited, false)
	common.SetContextKey(c, constant.ContextKeyTokenGroup, user.Group)
	common.SetContextKey(c, constant.ContextKeyTokenModelLimitEnabled, false)
	common.SetContextKey(c, constant.ContextKeyTokenModelLimit, map[string]bool{})
	common.SetContextKey(c, constant.ContextKeyTokenCrossGroupRetry, false)
	common.SetContextKey(c, constant.ContextKeyTokenAutoGroups, []string{})
	common.SetContextKey(c, constant.ContextKeyAccountWallet, true)
	return true
}

// AccountWalletRelay is restricted to authenticated dashboard management
// routes. No HTTP header or body field enables account-wallet billing.
func AccountWalletRelay() gin.HandlerFunc {
	return func(c *gin.Context) {
		c.Header("Cache-Control", "no-store")
		identity, ok := GetSessionAuthIdentity(c)
		trusted, authenticated := GetAuthIdentity(c)
		if !ok || !authenticated || trusted != identity || c.GetBool("use_access_token") || strings.HasPrefix(identity.SessionID, "pat:") {
			abortWithOpenAiMessage(c, http.StatusUnauthorized, "A dashboard login session is required")
			return
		}
		if !SetupAccountWalletContext(c, identity.UserID) {
			return
		}
		// Normalize routing to ordinary chat completions, without the legacy
		// playground's synthetic token or request-selected group behavior.
		path, rawPath, authorization := c.Request.URL.Path, c.Request.URL.RawPath, c.Request.Header.Get("Authorization")
		c.Request.URL.Path, c.Request.URL.RawPath = "/v1/chat/completions", ""
		c.Request.Header.Del("Authorization")
		c.Request.Header.Del("X-AIToken-Id")
		defer func() {
			c.Request.URL.Path, c.Request.URL.RawPath = path, rawPath
			c.Request.Header.Set("Authorization", authorization)
		}()
		ModelRequestRateLimit()(c)
	}
}
