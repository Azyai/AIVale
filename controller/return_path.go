package controller

import (
	"net/url"
	"strings"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/middleware"
	"github.com/QuantumNous/new-api/setting/system_setting"
	"github.com/gin-gonic/gin"
)

func paymentReturnPath(suffix string, contexts ...*gin.Context) string {
	if len(contexts) > 0 && contexts[0] != nil && middleware.GetRequestSiteID(contexts[0]) > 0 {
		return middleware.RequestSiteOrigin(contexts[0]) + suffix
	}
	base := strings.TrimRight(system_setting.ServerAddress, "/")
	return base + suffix
}

func validPaymentReturnURL(c *gin.Context, raw string) bool {
	if middleware.GetRequestSiteID(c) == 0 {
		return common.ValidateRedirectURL(raw) == nil
	}
	canonical, err := url.Parse(paymentReturnPath("", c))
	if err != nil || canonical.Host == "" {
		return false
	}
	candidate, err := url.Parse(raw)
	return err == nil && candidate.Scheme == canonical.Scheme && candidate.Host == canonical.Host && candidate.User == nil && candidate.Opaque == ""
}
