package router

import (
	"embed"
	"html"
	"net/http"
	"os"
	"strconv"
	"strings"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/controller"
	"github.com/QuantumNous/new-api/middleware"
	"github.com/QuantumNous/new-api/model"
	"github.com/gin-contrib/gzip"
	"github.com/gin-gonic/gin"
)

// WebAssets holds the embedded dashboard frontend assets.
type WebAssets struct {
	BuildFS   embed.FS
	IndexPage []byte
}

func SetWebRouter(router *gin.Engine, assets WebAssets, pluginDispatcher gin.HandlerFunc) {
	frontendFS := common.EmbedFolder(assets.BuildFS, "web/dist")
	compress := gzip.Gzip(gzip.DefaultCompression)
	mainFrontend := strings.TrimSuffix(os.Getenv("FRONTEND_BASE_URL"), "/")
	if common.IsMasterNode && mainFrontend != "" {
		mainFrontend = ""
		common.SysLog("FRONTEND_BASE_URL is ignored on master node")
	}
	// A shared frontend redirect would discard the subsite's origin and
	// site-specific HTML bootstrap. Keep its pages and assets on this host.
	redirectMain := func(c *gin.Context) bool {
		return mainFrontend != "" && middleware.GetRequestSiteID(c) == 0
	}

	router.NoRoute(
		pluginDispatcher,
		middleware.RouteTag("web"),
		func(c *gin.Context) {
			// ServeFrontendFiles sends build files already compressed.
			if !redirectMain(c) && !frontendFS.Exists("/", c.Request.URL.Path) {
				compress(c)
			}
		},
		middleware.AccessTokenAudit(),
		func(c *gin.Context) {
			if redirectMain(c) {
				c.Redirect(http.StatusMovedPermanently, mainFrontend+c.Request.RequestURI)
				c.Abort()
			}
		},
		middleware.GlobalWebRateLimit(frontendFS),
		middleware.Cache(),
		middleware.ServeFrontendFiles(frontendFS),
		func(c *gin.Context) {
			if strings.HasPrefix(c.Request.RequestURI, "/v1") || strings.HasPrefix(c.Request.RequestURI, "/api") || strings.HasPrefix(c.Request.RequestURI, "/assets") {
				controller.RelayNotFound(c)
				return
			}
			c.Header("Cache-Control", "no-store")
			page := string(assets.IndexPage)
			bootstrap := `<meta name="site-id" content="` + strconv.Itoa(c.GetInt("site_id")) + `">`
			if value, ok := c.Get("site"); ok {
				site, valid := value.(*model.Site)
				if !valid {
					c.AbortWithStatus(http.StatusServiceUnavailable)
					return
				}
				brand, err := site.GetBrand()
				if err != nil {
					c.AbortWithStatus(http.StatusServiceUnavailable)
					return
				}
				name := brand.SystemName
				if name == "" {
					name = site.Name
				}
				if start, end := strings.Index(page, "<title>"), strings.Index(page, "</title>"); start >= 0 && end > start {
					page = page[:start] + "<title>" + html.EscapeString(name) + page[end:]
				}
				page = strings.ReplaceAll(page, `name="title" content="京西智库"`, `name="title" content="`+html.EscapeString(name)+`"`)
				favicon := brand.Favicon
				if favicon == "" {
					favicon = brand.Logo
				}
				if favicon == "" {
					favicon = "/site-logo.svg"
				}
				icon := `<link rel="icon" href="` + html.EscapeString(favicon) + `">`
				if start := strings.Index(page, `<link rel="icon"`); start >= 0 {
					if end := strings.IndexByte(page[start:], '>'); end >= 0 {
						page = page[:start] + icon + page[start+end+1:]
					}
				} else {
					bootstrap += icon
				}
			}
			page = strings.Replace(page, "</head>", bootstrap+"</head>", 1)
			c.Data(http.StatusOK, "text/html; charset=utf-8", []byte(page))
		},
	)
}
