package middleware

import (
	"errors"
	"net/http"
	"strconv"
	"strings"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/pkg/agentapi"
	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
	"gorm.io/gorm/logger"
)

const personalTokenRelayKey = "personal_token_relay"

func IsPersonalTokenRelay(c *gin.Context) bool { return c.GetBool(personalTokenRelayKey) }

// PersonalTokenRelay binds a live dashboard session to its own explicitly
// selected personal token. The database snapshot is fresh even with Redis on.
// Call after UserAuth and before model rate limiting/channel selection.
func PersonalTokenRelay(required bool) gin.HandlerFunc {
	return func(c *gin.Context) {
		values := c.Request.Header.Values("X-AIToken-Id")
		if !required && len(values) == 0 {
			c.Next()
			return
		}
		c.Header("Cache-Control", "no-store")
		identity, ok := GetSessionAuthIdentity(c)
		trusted, authenticated := GetAuthIdentity(c)
		if !ok || !authenticated || trusted != identity || c.GetBool("use_access_token") || strings.HasPrefix(identity.SessionID, "pat:") {
			abortWithOpenAiMessage(c, http.StatusUnauthorized, "A dashboard login session is required")
			return
		}
		if len(values) != 1 {
			abortWithOpenAiMessage(c, http.StatusBadRequest, "One X-AIToken-Id header is required")
			return
		}
		id, err := agentapi.ParseID(values[0])
		if err != nil || int64(int(id)) != id {
			abortWithOpenAiMessage(c, http.StatusBadRequest, "X-AIToken-Id must be a positive token ID")
			return
		}
		var token model.Token
		err = model.DB.Session(&gorm.Session{Context: c.Request.Context(), Logger: logger.Discard}).Where("id = ? AND user_id = ? AND team_id = ?", id, identity.UserID, 0).Take(&token).Error
		if err != nil && !errors.Is(err, gorm.ErrRecordNotFound) {
			abortWithOpenAiMessage(c, http.StatusInternalServerError, "Unable to validate the personal Key")
			return
		}
		if err != nil || token.Key == "" || token.Status != common.TokenStatusEnabled ||
			(token.ExpiredTime != -1 && token.ExpiredTime < common.GetTimestamp()) ||
			(!token.UnlimitedQuota && token.RemainQuota <= 0) {
			abortWithOpenAiMessage(c, http.StatusForbidden, "The selected personal Key is unavailable")
			return
		}
		// Workspace headers/context never select the funding account. A personal
		// token must clear any ambient team value before normal relay billing.
		c.Set("team_id", 0)
		if !authorizeRelayToken(c, &token) {
			return
		}
		c.Set(personalTokenRelayKey, true)
		c.Header("X-AIToken-Id", strconv.Itoa(token.Id))
		// Use ordinary /v1 routing and token quota accounting. The legacy /pg
		// path otherwise replaces the token and marks billing as playground.
		path, rawPath, authorization := c.Request.URL.Path, c.Request.URL.RawPath, c.Request.Header.Get("Authorization")
		c.Request.URL.Path, c.Request.URL.RawPath = "/v1/chat/completions", ""
		c.Request.Header.Del("Authorization")
		defer func() {
			c.Request.URL.Path, c.Request.URL.RawPath = path, rawPath
			c.Request.Header.Set("Authorization", authorization)
		}()
		ModelRequestRateLimit()(c)
	}
}
