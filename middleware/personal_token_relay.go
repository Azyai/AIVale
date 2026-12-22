package middleware

import (
	"errors"
	"net/http"
	"net/url"
	"regexp"
	"strconv"
	"strings"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/constant"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/pkg/agentapi"
	"github.com/QuantumNous/new-api/pkg/jsplugin"
	"github.com/QuantumNous/new-api/service"
	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
	"gorm.io/gorm/logger"
)

const (
	personalTokenRelayKey     = "personal_token_relay"
	PersonalVideoStatusKey    = "personal_video_status"
	PersonalVideoReferenceKey = "personal_video_reference"
)

var personalVideoID = regexp.MustCompile(`^task_[a-zA-Z0-9]{32}$`)

func IsPersonalTokenRelay(c *gin.Context) bool { return c.GetBool(personalTokenRelayKey) }

// PersonalTokenRelay binds a live dashboard session to its own explicitly
// selected personal token. The database snapshot is fresh even with Redis on.
// Use only on /pg routes after UserAuth. Rate limit model submissions only.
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
		readingVideo := c.Request.Method == http.MethodGet
		// Spending the last available unit must not lock the owner out of
		// a paid result. Disabled, deleted and expired keys still fail closed.
		enabled := token.Status == common.TokenStatusEnabled || (readingVideo && token.Status == common.TokenStatusExhausted)
		if err != nil || token.Key == "" || !enabled ||
			(token.ExpiredTime != -1 && token.ExpiredTime < common.GetTimestamp()) ||
			(!readingVideo && !token.UnlimitedQuota && token.RemainQuota <= 0) {
			abortWithOpenAiMessage(c, http.StatusForbidden, "The selected personal Key is unavailable")
			return
		}
		// Workspace headers/context never select the funding account. A personal
		// token must clear any ambient team value before normal relay billing.
		c.Set("team_id", 0)
		if !authorizeRelayToken(c, &token) {
			return
		}
		target := strings.TrimPrefix(c.FullPath(), "/pg")
		if target == "/canvas/chat/completions" {
			target = "/chat/completions"
		}
		if readingVideo {
			task := personalVideo(c, c.Param("task_id"))
			if task == nil {
				return
			}
			// Only the host's public fields belong on a board. Plugin renderers
			// can include signed media URLs and raw provider diagnostics.
			c.Set(PersonalVideoStatusKey, task.ToOpenAIVideo())
			target = strings.Replace(target, ":task_id", c.Param("task_id"), 1)
		}
		c.Set(personalTokenRelayKey, true)
		c.Header("X-AIToken-Id", strconv.Itoa(token.Id))
		// Use ordinary /v1 routing and token quota accounting. The legacy /pg
		// path otherwise replaces the token and marks billing as playground.
		path, rawPath, authorization := c.Request.URL.Path, c.Request.URL.RawPath, c.Request.Header.Get("Authorization")
		uri := c.Request.RequestURI
		c.Request.URL.Path, c.Request.URL.RawPath = "/v1"+target, ""
		c.Request.RequestURI = c.Request.URL.RequestURI()
		c.Request.Header.Del("Authorization")
		c.Request.Header.Del("X-AIToken-Id")
		defer func() {
			c.Request.URL.Path, c.Request.URL.RawPath = path, rawPath
			c.Request.RequestURI = uri
			c.Request.Header.Set("Authorization", authorization)
			c.Request.Header.Set("X-AIToken-Id", values[0])
		}()
		if readingVideo {
			c.Next()
			return
		}
		ModelRequestRateLimit()(c)
	}
}

// Status, download and reuse as input must all enforce the same ownership
// and model policy. The selected Key is already bound by authorizeRelayToken.
func personalVideo(c *gin.Context, id string) *model.Task {
	tokenID := c.GetInt("token_id")
	if tokenID <= 0 || !personalVideoID.MatchString(id) {
		abortWithOpenAiMessage(c, http.StatusNotFound, "Video not found")
		return nil
	}
	task, exists, err := model.GetByTaskId(c.GetInt("id"), id)
	if err != nil {
		abortWithOpenAiMessage(c, http.StatusInternalServerError, "Unable to load the video")
		return nil
	}
	limits, _ := common.GetContextKeyType[map[string]bool](c, constant.ContextKeyTokenModelLimit)
	if !exists || task == nil || task.TaskID != id || task.PrivateData.TokenId != tokenID ||
		task.PrivateData.Execution == nil || task.PrivateData.Execution.RequestPath != "/v1/videos" ||
		!task.ResultRetrievable() || (c.GetBool("token_model_limit_enabled") && !TokenModelLimitAllows(limits, task.Properties.OriginModelName)) {
		abortWithOpenAiMessage(c, http.StatusNotFound, "Video not found")
		return nil
	}
	return task
}

// Resolve only the canvas extension video_url.task_id, before decoding the
// request for channel selection and billing. No extra upstream job or download
// is needed. The raw client body remains free of private provider URLs.
func resolvePersonalVideoReferences(c *gin.Context, pinned jsplugin.PinnedEndpoint, request map[string]any) bool {
	metadata, _ := request["metadata"].(map[string]any)
	content, _ := metadata["content"].([]any)
	target := pinned.MappedModel
	if target == "" {
		target = pinned.Model
	}
	limit := 0
	switch {
	case strings.HasPrefix(target, "doubao-seedance-2-0-"):
		limit = 3
	case strings.HasPrefix(target, "doubao-seedance-2-5-"):
		limit = 10
	case target == "sandai/magi-2":
		limit = 5
	}
	videos := 0
	for _, raw := range content {
		part, _ := raw.(map[string]any)
		if part["type"] == "video_url" {
			videos++
		}
		video, _ := part["video_url"].(map[string]any)
		value, present := video["task_id"]
		if !present {
			continue
		}
		id, ok := value.(string)
		if !ok || len(video) != 1 || part["type"] != "video_url" || part["role"] != "reference_video" || request["content"] != nil || videos > limit {
			abortWithOpenAiMessage(c, http.StatusBadRequest, "Invalid or unsupported video reference")
			return false
		}
		task := personalVideo(c, id)
		if task == nil {
			return false
		}
		if task.Status != model.TaskStatusSuccess {
			abortWithOpenAiMessage(c, http.StatusConflict, "The reference video has not completed successfully")
			return false
		}
		source := task.PrivateData.ResultURL
		u, err := url.Parse(source)
		if err != nil || u.Scheme != "https" || u.Hostname() == "" || u.User != nil || u.Fragment != "" ||
			strings.ContainsAny(source, "\\ \t\r\n") || strings.HasPrefix(u.Path, "/v1/videos/") ||
			strings.HasPrefix(u.Path, "/v1/tasks/") || strings.HasPrefix(u.Path, "/pg/videos/") ||
			service.ValidateSSRFProtectedFetchURL(source) != nil {
			abortWithOpenAiMessage(c, http.StatusGone, "The generated video has no reusable HTTPS link")
			return false
		}
		part["video_url"] = map[string]any{"url": source}
		c.Set(PersonalVideoReferenceKey, true)
	}
	if c.GetBool(PersonalVideoReferenceKey) && videos > limit {
		abortWithOpenAiMessage(c, http.StatusBadRequest, "Too many video references")
		return false
	}
	return true
}
