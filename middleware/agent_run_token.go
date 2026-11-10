package middleware

import (
	"errors"
	"net/http"
	"strings"

	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/pkg/agentapi"
	agenttypes "github.com/QuantumNous/new-api/types/agent"
	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
)

const agentRunAuthWriterKey = "agent_run_auth_writer"

// AgentRunTokenAuth keeps the existing model TokenAuth for admission. Historical
// reads have a separate fresh DB validator, because quota exhaustion is not
// revocation. Both chains accept only one Authorization Bearer credential.
func AgentRunTokenAuth(readOnly bool) []gin.HandlerFunc {
	auth := TokenAuth()
	if readOnly {
		auth = agentRunReadToken
	}
	return []gin.HandlerFunc{agentRunTokenEnvelope, auth, agentRunTokenContinuation}
}

func agentRunTokenEnvelope(c *gin.Context) {
	c.Header("Cache-Control", "no-store")
	c.Set(agentModelTokenIdentityContextKey, nil)
	values := c.Request.Header.Values("Authorization")
	if len(values) != 1 || !strings.HasPrefix(values[0], "Bearer ") {
		agentapi.WriteError(c, agenttypes.NewError(agenttypes.AuthRequired, nil))
		return
	}
	key := strings.TrimPrefix(strings.TrimPrefix(values[0], "Bearer "), "sk-")
	if len(key) < 1 || len(key) > 128 {
		agentapi.WriteError(c, agenttypes.NewError(agenttypes.AuthRequired, nil))
		return
	}
	for _, character := range []byte(key) {
		if !(character >= 'a' && character <= 'z' || character >= 'A' && character <= 'Z' || character >= '0' && character <= '9' || character == '_') {
			agentapi.WriteError(c, agenttypes.NewError(agenttypes.AuthRequired, nil))
			return
		}
	}
	for _, header := range []string{"X-Api-Key", "Api-Key", "X-Goog-Api-Key", "Mj-Api-Secret", "Sec-WebSocket-Protocol"} {
		if len(c.Request.Header.Values(header)) != 0 {
			agentapi.WriteError(c, agenttypes.NewError(agenttypes.AuthRequired, nil))
			return
		}
	}
	for name := range c.Request.URL.Query() {
		switch strings.ToLower(name) {
		case "key", "token", "api_key", "access_token", "authorization":
			agentapi.WriteError(c, agenttypes.NewError(agenttypes.AuthRequired, nil))
			return
		}
	}
	original := c.Writer
	writer := &agentWorkspaceAuthWriter{ResponseWriter: original, status: http.StatusOK, size: -1}
	c.Set(agentRunAuthWriterKey, writer)
	c.Writer = writer
	defer func() {
		if c.Writer == writer {
			c.Writer = original
			c.Set(agentRunAuthWriterKey, nil)
		}
	}()
	c.Next()
	if c.Writer != writer {
		return
	}
	c.Writer = original
	c.Set(agentRunAuthWriterKey, nil)
	code := agenttypes.AuthRequired
	if writer.status >= 500 || writer.status < 400 {
		code = agenttypes.InternalError
	}
	agentapi.WriteError(c, agenttypes.NewError(code, nil))
}

func agentRunReadToken(c *gin.Context) {
	key := strings.TrimPrefix(strings.TrimPrefix(c.GetHeader("Authorization"), "Bearer "), "sk-")
	identity, err := model.ReadAgentRunCredential(model.DB.WithContext(c.Request.Context()), key, c.ClientIP())
	if err != nil {
		status := http.StatusUnauthorized
		if !errors.Is(err, gorm.ErrRecordNotFound) && !errors.Is(err, model.ErrTokenInvalid) {
			status = http.StatusInternalServerError
		}
		c.AbortWithStatus(status)
		return
	}
	c.Set(agentModelTokenIdentityContextKey, identity)
	c.Next()
}

func agentRunTokenContinuation(c *gin.Context) {
	value, exists := c.Get(agentRunAuthWriterKey)
	writer, valid := value.(*agentWorkspaceAuthWriter)
	if !exists || !valid || c.Writer != writer {
		agentapi.WriteError(c, agenttypes.NewError(agenttypes.InternalError, nil))
		return
	}
	c.Writer = writer.ResponseWriter
	c.Set(agentRunAuthWriterKey, nil)
	if writer.Written() {
		agentapi.WriteError(c, agenttypes.NewError(agenttypes.InternalError, nil))
		return
	}
	if identity, ok := GetAgentModelTokenIdentity(c); !ok || !identity.Valid() {
		agentapi.WriteError(c, agenttypes.NewError(agenttypes.AuthRequired, nil))
		return
	}
	c.Next()
}
