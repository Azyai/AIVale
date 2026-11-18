package controller

import (
	"fmt"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/middleware"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/setting/system_setting"
	"github.com/gin-gonic/gin"
)

func siteVerificationKey(c *gin.Context, email string) string {
	if siteID := middleware.GetRequestSiteID(c); siteID > 0 {
		return fmt.Sprintf("site:%d:%s", siteID, email)
	}
	return email
}

func siteMailIdentity(c *gin.Context) (string, string) {
	if value, exists := c.Get("site"); exists {
		if site, ok := value.(*model.Site); ok && site.ID == middleware.GetRequestSiteID(c) {
			return middleware.RequestSiteOrigin(c), site.Name
		}
	}
	return system_setting.ServerAddress, common.SystemName
}
