package router

import (
	"os"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/middleware"

	"github.com/gin-gonic/gin"
)

func SetRouter(router *gin.Engine, assets WebAssets) {
	router.Use(middleware.ResolveSite())
	router.Use(middleware.AgentPlatformGate())
	SetApiRouter(router)
	SetDashboardRouter(router)
	SetRelayRouter(router)
	SetTaskPluginProtocolRouter(router)
	SetVideoRouter(router)
	SetTaskRouter(router)
	pluginDispatcher := SetPluginRouter(router)
	if err := os.MkdirAll(common.LoginMediaDir(), os.ModePerm); err != nil {
		common.SysLog("failed to create login media dir: " + err.Error())
	}
	// Admin-uploaded login panel media, stored under the persistent data dir.
	router.Static("/uploads", common.LoginMediaDir())
	SetWebRouter(router, assets, pluginDispatcher)
}
