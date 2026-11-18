package model

import (
	"context"
	"net/url"
	"os"
	"strings"

	"github.com/QuantumNous/new-api/setting/system_setting"
)

type siteContextKey struct{}

func WithSiteContext(ctx context.Context, siteID int) context.Context {
	return context.WithValue(ctx, siteContextKey{}, siteID)
}

func SiteIDFromContext(ctx context.Context) (int, bool) {
	if ctx == nil {
		return 0, false
	}
	id, ok := ctx.Value(siteContextKey{}).(int)
	return id, ok && id >= 0
}

// IsMainSiteHost accepts only deployment-owned main hosts. Unknown domains
// never fall back to the platform site, including before any partner exists.
func IsMainSiteHost(host string) bool {
	host = strings.TrimSuffix(strings.ToLower(strings.TrimSpace(host)), ".")
	if host == "localhost" || host == "127.0.0.1" || host == "::1" {
		return true
	}
	for configured := range strings.SplitSeq(os.Getenv("MAIN_SITE_DOMAINS"), ",") {
		configured = strings.TrimSuffix(strings.ToLower(strings.TrimSpace(configured)), ".")
		if configured != "" && configured == host {
			return true
		}
	}
	for _, configured := range []string{system_setting.ServerAddress, system_setting.TaskPublicAddress} {
		address, err := url.Parse(configured)
		if err == nil && address.Hostname() != "" && strings.EqualFold(strings.TrimSuffix(address.Hostname(), "."), host) {
			return true
		}
	}
	return false
}
