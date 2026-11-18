package middleware

import (
	"errors"
	"net"
	"net/http"
	"os"
	"strconv"
	"strings"

	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/setting/system_setting"
	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
)

// ResolveSite must run before all public authentication and relay routes.
// Host selects an existing deployment; it never grants a user membership.
// Forwarded host and tenant headers are deliberately not accepted.
func ResolveSite() gin.HandlerFunc {
	return func(c *gin.Context) {
		host := c.Request.Host
		if strings.ContainsAny(host, "/\\@ ,\t\r\n") {
			writeSiteError(c, http.StatusNotFound, "SITE_NOT_FOUND")
			return
		}
		if hostname, _, err := net.SplitHostPort(host); err == nil {
			host = hostname
		}
		host = strings.TrimSuffix(strings.ToLower(host), ".")
		siteID := 0
		if !model.IsMainSiteHost(host) {
			canonical, err := model.NormalizeSiteDomain(host)
			if err != nil {
				writeSiteError(c, http.StatusNotFound, "SITE_NOT_FOUND")
				return
			}
			site, err := model.GetSiteByDomain(canonical)
			if err != nil {
				status := http.StatusServiceUnavailable
				if errors.Is(err, gorm.ErrRecordNotFound) {
					status = http.StatusNotFound
				}
				writeSiteError(c, status, "SITE_NOT_FOUND")
				return
			}
			if site.Status != model.SiteStatusEnabled {
				writeSiteError(c, http.StatusForbidden, "SITE_DISABLED")
				return
			}
			siteID = site.ID
			c.Set("site", site)
		}
		c.Set("site_id", siteID)
		c.Request = c.Request.WithContext(model.WithSiteContext(c.Request.Context(), siteID))
		path := c.Request.URL.Path
		if siteID > 0 && (strings.HasPrefix(path, "/api/oauth/") || strings.Contains(path, "/passkey") || strings.HasSuffix(path, "/reset_passkey")) {
			writeSiteError(c, http.StatusForbidden, "SITE_AUTH_METHOD_UNAVAILABLE")
			return
		}
		c.Next()
	}
}

func GetRequestSiteID(c *gin.Context) int { return c.GetInt("site_id") }

// RequestSiteOrigin is deployment-owned. Only a registered *.localhost site
// may retain its directly observed development port and HTTP scheme.
func RequestSiteOrigin(c *gin.Context) string {
	if GetRequestSiteID(c) == 0 {
		return strings.TrimRight(system_setting.ServerAddress, "/")
	}
	value, _ := c.Get("site")
	site, ok := value.(*model.Site)
	if !ok || site.ID != GetRequestSiteID(c) {
		return ""
	}
	if origin := siteOriginOverride(site.Domain); origin != "" {
		return origin
	}
	origin := "https://" + site.Domain
	if !strings.HasSuffix(site.Domain, ".localhost") {
		return origin
	}
	host, port := c.Request.Host, ""
	if parsedHost, parsedPort, err := net.SplitHostPort(host); err == nil {
		host, port = parsedHost, parsedPort
		portNumber, err := strconv.Atoi(port)
		if err != nil || portNumber <= 0 || portNumber > 65535 {
			return origin
		}
	}
	if !strings.EqualFold(strings.TrimSuffix(host, "."), site.Domain) {
		return origin
	}
	scheme := "https://"
	if c.Request.TLS == nil {
		scheme = "http://"
	}
	if port != "" {
		return scheme + net.JoinHostPort(site.Domain, port)
	}
	return scheme + site.Domain
}

// siteOriginOverride resolves a registered site domain to its deployment-owned
// public origin. A site that is only reachable through a reverse-proxy entry
// whose address differs from the registered domain (for example an IP:port
// entry before the domain is filed) must declare that entry explicitly in
// SITE_ORIGIN_OVERRIDES; the browser-visible origin is never inferred from the
// proxied request. Entries are comma-separated domain=origin pairs.
func siteOriginOverride(domain string) string {
	raw := os.Getenv("SITE_ORIGIN_OVERRIDES")
	if raw == "" {
		return ""
	}
	for entry := range strings.SplitSeq(raw, ",") {
		key, value, found := strings.Cut(entry, "=")
		if !found {
			continue
		}
		if strings.EqualFold(strings.TrimSpace(key), domain) {
			return strings.TrimRight(strings.TrimSpace(value), "/")
		}
	}
	return ""
}

func RequireMainSite() gin.HandlerFunc {
	return func(c *gin.Context) {
		if GetRequestSiteID(c) != 0 {
			writeSiteError(c, http.StatusForbidden, "SITE_MAIN_REQUIRED")
			return
		}
		c.Next()
	}
}

// RequireSiteSession excludes API keys and PATs from site administration.
func RequireSiteSession() gin.HandlerFunc {
	return func(c *gin.Context) {
		identity, ok := GetSessionAuthIdentity(c)
		if !ok || identity.SiteID != GetRequestSiteID(c) {
			writeSiteError(c, http.StatusUnauthorized, "SITE_SESSION_REQUIRED")
			return
		}
		c.Next()
	}
}

func requestUserSiteMatches(c *gin.Context, userSiteID int) bool {
	return userSiteID == GetRequestSiteID(c)
}

func writeSiteError(c *gin.Context, status int, code string) {
	c.Header("Cache-Control", "no-store")
	c.AbortWithStatusJSON(status, gin.H{"success": false, "code": code, "message": "当前站点不可访问或不支持此操作"})
}
