package controller

import (
	"errors"
	"io"
	"net/http"
	"slices"
	"strconv"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/service"
	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
)

// Site request parsing deliberately rejects unknown fields, including nested
// brand fields, instead of accepting global options or account ownership data.
func decodeSiteRequest(c *gin.Context, target any, allowed ...string) bool {
	data, err := io.ReadAll(http.MaxBytesReader(c.Writer, c.Request.Body, 16<<10))
	if err != nil {
		writeSiteError(c, model.ErrSiteInvalid)
		return false
	}
	if err := decodeSitePayload(data, target, allowed); err != nil {
		writeSiteError(c, err)
		return false
	}
	return true
}

func decodeSitePayload(data []byte, target any, allowed []string) error {
	fields, err := common.UnmarshalJSONObjectStrict(data)
	if err != nil {
		return model.ErrSiteInvalid
	}
	for field := range fields {
		if !slices.Contains(allowed, field) {
			return model.ErrSiteInvalid
		}
	}
	if raw, exists := fields["brand"]; exists {
		brand, err := common.UnmarshalJSONObjectStrict(raw)
		if err != nil {
			return model.ErrSiteInvalid
		}
		for field := range brand {
			switch field {
			case "system_name", "logo", "favicon", "home_title", "home_description", "footer_text", "login_title", "login_description", "login_media", "login_tags", "theme_defaults", "page_visibility":
			default:
				return model.ErrSiteInvalid
			}
		}
		if update, ok := target.(*model.SiteUpdateInput); ok {
			_, update.PageVisibilitySet = brand["page_visibility"]
		}
	}
	if err := common.Unmarshal(data, target); err != nil {
		return model.ErrSiteInvalid
	}
	return nil
}

func writeSiteError(c *gin.Context, err error) {
	status, code, message := http.StatusInternalServerError, "SITE_INTERNAL_ERROR", "Unable to process site configuration"
	switch {
	case errors.Is(err, errBrandImageTooLarge):
		status, code, message = http.StatusRequestEntityTooLarge, "SITE_IMAGE_TOO_LARGE", "The image must fit within 2 MiB before and after processing"
	case errors.Is(err, errBrandImageInvalid):
		status, code, message = http.StatusBadRequest, "SITE_INVALID_IMAGE", "Choose a PNG or JPEG up to 4096 pixels per side and 4 megapixels in total"
	case errors.Is(err, model.ErrSiteInvalid), errors.Is(err, common.ErrAccountPasswordLength), errors.Is(err, common.ErrPasswordLegacyLimit):
		status, code, message = http.StatusBadRequest, "SITE_INVALID", err.Error()
	case errors.Is(err, model.ErrSiteForbidden):
		status, code, message = http.StatusForbidden, "SITE_FORBIDDEN", err.Error()
	case errors.Is(err, model.ErrSiteUnavailable):
		status, code, message = http.StatusForbidden, "SITE_UNAVAILABLE", err.Error()
	case errors.Is(err, gorm.ErrRecordNotFound):
		status, code, message = http.StatusNotFound, "SITE_NOT_FOUND", "Site not found"
	case errors.Is(err, model.ErrSiteRevisionConflict):
		status, code, message = http.StatusConflict, "SITE_REVISION_CONFLICT", err.Error()
	case errors.Is(err, model.ErrSiteDomainTaken):
		status, code, message = http.StatusConflict, "SITE_DOMAIN_TAKEN", err.Error()
	case errors.Is(err, model.ErrSiteRequestConflict):
		status, code, message = http.StatusConflict, "SITE_REQUEST_CONFLICT", err.Error()
	case model.AgentUniqueConstraint(err):
		status, code, message = http.StatusConflict, "SITE_CONFLICT", "Site domain or administrator account is already in use"
	default:
		_ = c.Error(err)
	}
	c.JSON(status, gin.H{"success": false, "code": code, "message": message})
}

func siteRequestID(c *gin.Context) (int, bool) {
	value, exists := c.Get("site_id")
	siteID, valid := value.(int)
	if !exists || !valid || siteID < 0 {
		writeSiteError(c, model.ErrSiteForbidden)
		return 0, false
	}
	return siteID, true
}

func GetSites(c *gin.Context) {
	siteID, ok := siteRequestID(c)
	if !ok {
		return
	}
	page := common.GetPageQuery(c)
	sites, total, err := model.ListSites(c.GetInt("id"), siteID, page)
	if err != nil {
		writeSiteError(c, err)
		return
	}
	items := make([]model.SiteView, 0, len(sites))
	for _, site := range sites {
		view, err := site.View(true)
		if err != nil {
			writeSiteError(c, err)
			return
		}
		view.CanManageBrand = true
		items = append(items, view)
	}
	page.SetItems(items)
	page.SetTotal(int(total))
	common.ApiSuccess(c, page)
}

func CreateSite(c *gin.Context) {
	siteID, ok := siteRequestID(c)
	if !ok {
		return
	}
	if siteID != 0 || c.GetInt("role") != common.RoleRootUser {
		writeSiteError(c, model.ErrSiteForbidden)
		return
	}
	var input model.SiteCreateInput
	if !decodeSiteRequest(c, &input, "request_id", "domain", "name", "admin_username", "admin_password", "admin_display_name", "admin_email", "brand") {
		return
	}
	// Provisioning a site grants a new account administrator privilege, so it
	// consumes the same account-creation proof as the existing user admin API.
	if requireAdminUserProof(c, service.VerificationScopeAdminUserCreate, service.AdminUserCreateContext{Role: common.RoleAdminUser}) == nil {
		return
	}
	site, err := model.CreateSite(c.GetInt("id"), siteID, input)
	if err != nil {
		writeSiteError(c, err)
		return
	}
	view, err := site.View(true)
	if err != nil {
		writeSiteError(c, err)
		return
	}
	view.CanManageBrand = true
	recordManageAuditFor(c, site.AdminUserID, "site.create", map[string]any{"site_id": site.ID, "domain": site.Domain, "revision": site.Revision})
	common.ApiSuccess(c, view)
}

func UpdateSite(c *gin.Context) {
	requestSiteID, ok := siteRequestID(c)
	if !ok {
		return
	}
	if requestSiteID != 0 || c.GetInt("role") != common.RoleRootUser {
		writeSiteError(c, model.ErrSiteForbidden)
		return
	}
	siteID, err := strconv.Atoi(c.Param("id"))
	if err != nil || siteID <= 0 {
		writeSiteError(c, model.ErrSiteInvalid)
		return
	}
	var input model.SiteUpdateInput
	images, ok := decodeBrandUpdate(c, &input, []string{"logo", "favicon", "login_media"}, "expected_revision", "name", "domain", "status", "brand")
	if !ok {
		return
	}
	if len(images) > 0 && input.Brand == nil {
		writeSiteError(c, model.ErrSiteInvalid)
		return
	}
	input.Images = images
	site, err := model.UpdateSite(c.GetInt("id"), requestSiteID, siteID, input)
	if err != nil {
		writeSiteError(c, err)
		return
	}
	view, err := site.View(true)
	if err != nil {
		writeSiteError(c, err)
		return
	}
	view.CanManageBrand = true
	recordManageAuditFor(c, site.AdminUserID, "site.update", map[string]any{"site_id": site.ID, "status": site.Status, "revision": site.Revision})
	common.ApiSuccess(c, view)
}

func GetSelfSite(c *gin.Context) {
	siteID, ok := siteRequestID(c)
	if !ok {
		return
	}
	user, err := model.GetUserById(c.GetInt("id"), false)
	if err != nil || user.SiteID != siteID || user.Status != common.UserStatusEnabled {
		writeSiteError(c, model.ErrSiteForbidden)
		return
	}
	if siteID == 0 {
		common.ApiSuccess(c, model.SiteView{Status: model.SiteStatusEnabled})
		return
	}
	site, err := model.GetSiteByID(siteID)
	if err != nil {
		writeSiteError(c, err)
		return
	}
	if site.Status != model.SiteStatusEnabled {
		writeSiteError(c, model.ErrSiteUnavailable)
		return
	}
	view, err := site.View(false)
	if err != nil {
		writeSiteError(c, err)
		return
	}
	view.CanManageBrand = user.Id == site.AdminUserID && user.Role == common.RoleAdminUser
	common.ApiSuccess(c, view)
}

func UpdateSelfSiteBrand(c *gin.Context) {
	siteID, ok := siteRequestID(c)
	if !ok {
		return
	}
	current, _ := c.Get("site")
	ownerSite, _ := current.(*model.Site)
	if siteID == 0 || ownerSite == nil || ownerSite.ID != siteID || ownerSite.AdminUserID != c.GetInt("id") || c.GetInt("role") != common.RoleAdminUser {
		writeSiteError(c, model.ErrSiteForbidden)
		return
	}
	var input model.SiteUpdateInput
	images, ok := decodeBrandUpdate(c, &input, []string{"logo", "favicon", "login_media"}, "expected_revision", "brand")
	if !ok {
		return
	}
	input.Images = images
	if input.Brand == nil {
		writeSiteError(c, model.ErrSiteInvalid)
		return
	}
	site, err := model.UpdateSite(c.GetInt("id"), siteID, siteID, input)
	if err != nil {
		writeSiteError(c, err)
		return
	}
	view, err := site.View(false)
	if err != nil {
		writeSiteError(c, err)
		return
	}
	view.CanManageBrand = true
	recordManageAuditFor(c, c.GetInt("id"), "site.brand.update", map[string]any{"site_id": site.ID, "revision": site.Revision})
	common.ApiSuccess(c, view)
}
