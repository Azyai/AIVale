package model

import (
	"crypto/sha256"
	"errors"
	"fmt"
	"net"
	"net/mail"
	"net/url"
	"path"
	"strings"
	"unicode"
	"unicode/utf8"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/relaykit/dto"
	"golang.org/x/net/idna"
	"gorm.io/gorm"
)

const (
	SiteStatusEnabled  = "enabled"
	SiteStatusDisabled = "disabled"
	siteMaxRevision    = 1<<53 - 1
)

var (
	ErrSiteInvalid          = errors.New("invalid site configuration")
	ErrSiteForbidden        = errors.New("site management is not allowed")
	ErrSiteUnavailable      = errors.New("site is unavailable")
	ErrSiteRevisionConflict = errors.New("site changed; reload before saving")
	ErrSiteDomainTaken      = errors.New("site domain is already in use")
	ErrSiteRequestConflict  = errors.New("site creation request conflicts with an earlier request")
)

// Site is a hosted presentation and account boundary, never a second wallet.
// The primary site is implicit ID 0 and is not inserted into this table.
type Site struct {
	ID                int    `json:"id" gorm:"primaryKey;autoIncrement"`
	Domain            string `json:"domain" gorm:"type:varchar(253);not null;uniqueIndex"`
	Name              string `json:"name" gorm:"type:varchar(128);not null"`
	AdminUserID       int    `json:"admin_user_id" gorm:"not null;uniqueIndex"`
	Status            string `json:"status" gorm:"type:varchar(16);not null;index"`
	Revision          int64  `json:"revision" gorm:"type:bigint;not null"`
	BrandJSON         string `json:"-" gorm:"type:text;not null"`
	CreatorUserID     int    `json:"-" gorm:"not null;uniqueIndex:idx_site_creation_request,priority:1"`
	CreateRequestHash string `json:"-" gorm:"type:char(64);not null;uniqueIndex:idx_site_creation_request,priority:2"`
	CreatePayloadHash string `json:"-" gorm:"type:char(64);not null"`
	CreatedAt         int64  `json:"created_at" gorm:"type:bigint;not null"`
	UpdatedAt         int64  `json:"updated_at" gorm:"type:bigint;not null"`
}

func (Site) TableName() string { return "sites" }

// SiteAudit commits with the corresponding mutation in the primary database.
// Snapshots contain public configuration only, never account credentials.
type SiteAudit struct {
	ID          int    `gorm:"primaryKey"`
	SiteID      int    `gorm:"not null;uniqueIndex:idx_site_audit_revision,priority:1"`
	Revision    int64  `gorm:"type:bigint;not null;uniqueIndex:idx_site_audit_revision,priority:2"`
	ActorUserID int    `gorm:"not null;index"`
	ActorSiteID int    `gorm:"type:bigint;not null"`
	Action      string `gorm:"type:varchar(32);not null"`
	BeforeJSON  string `gorm:"type:text;not null"`
	AfterJSON   string `gorm:"type:text;not null"`
	CreatedAt   int64  `gorm:"type:bigint;not null"`
}

func (SiteAudit) TableName() string { return "site_audits" }

// Brand fields are inert presentation data; no arbitrary HTML, script, CSS,
// credentials, global options or permission/navigation grants are accepted.
type SiteBrand struct {
	SystemName       string            `json:"system_name"`
	Logo             string            `json:"logo"`
	Favicon          string            `json:"favicon"`
	HomeTitle        string            `json:"home_title"`
	HomeDescription  string            `json:"home_description"`
	FooterText       string            `json:"footer_text"`
	LoginTitle       string            `json:"login_title"`
	LoginDescription string            `json:"login_description"`
	LoginMedia       string            `json:"login_media"`
	LoginTags        string            `json:"login_tags"`
	ThemeDefaults    map[string]string `json:"theme_defaults,omitempty"`
}

type SiteView struct {
	ID             int       `json:"id"`
	Domain         string    `json:"domain"`
	Name           string    `json:"name"`
	AdminUserID    int       `json:"admin_user_id,omitempty"`
	Status         string    `json:"status"`
	Revision       int64     `json:"revision"`
	Brand          SiteBrand `json:"brand"`
	CreatedAt      int64     `json:"created_at"`
	UpdatedAt      int64     `json:"updated_at"`
	CanManageBrand bool      `json:"can_manage_brand"`
}

func (site *Site) GetBrand() (SiteBrand, error) {
	var brand SiteBrand
	if site == nil || common.UnmarshalJsonStr(site.BrandJSON, &brand) != nil {
		return brand, ErrSiteInvalid
	}
	return brand, ValidateSiteBrand(brand)
}

func (site *Site) View(includeAdministrator bool) (SiteView, error) {
	brand, err := site.GetBrand()
	if err != nil {
		return SiteView{}, err
	}
	view := SiteView{ID: site.ID, Domain: site.Domain, Name: site.Name, Status: site.Status,
		Revision: site.Revision, Brand: brand, CreatedAt: site.CreatedAt, UpdatedAt: site.UpdatedAt}
	if includeAdministrator {
		view.AdminUserID = site.AdminUserID
	}
	return view, nil
}

// NormalizeSiteDomain accepts a DNS hostname, never a URL, port or wildcard.
func NormalizeSiteDomain(domain string) (string, error) {
	domain = strings.TrimSuffix(strings.TrimSpace(domain), ".")
	if domain == "" || strings.ContainsAny(domain, "/\\:@?#%*\x00") {
		return "", ErrSiteInvalid
	}
	canonical, err := idna.Lookup.ToASCII(domain)
	canonical = strings.ToLower(canonical)
	if err != nil || len(canonical) > 253 || !strings.Contains(canonical, ".") || net.ParseIP(canonical) != nil {
		return "", ErrSiteInvalid
	}
	for label := range strings.SplitSeq(canonical, ".") {
		if label == "" || len(label) > 63 || label[0] == '-' || label[len(label)-1] == '-' {
			return "", ErrSiteInvalid
		}
		for _, ch := range label {
			if !(ch >= 'a' && ch <= 'z' || ch >= '0' && ch <= '9' || ch == '-') {
				return "", ErrSiteInvalid
			}
		}
	}
	return canonical, nil
}

func ValidateSiteBrand(brand SiteBrand) error {
	for _, field := range []struct {
		value string
		limit int
	}{
		{brand.SystemName, 80}, {brand.HomeTitle, 160}, {brand.HomeDescription, 1000},
		{brand.FooterText, 500}, {brand.LoginTitle, 160}, {brand.LoginDescription, 1000}, {brand.LoginTags, 500},
	} {
		if !utf8.ValidString(field.value) || utf8.RuneCountInString(field.value) > field.limit || strings.ContainsRune(field.value, 0) {
			return ErrSiteInvalid
		}
	}
	for _, value := range []string{brand.Logo, brand.Favicon, brand.LoginMedia} {
		if value == "" {
			continue
		}
		if len(value) > 2048 || strings.IndexFunc(value, unicode.IsControl) >= 0 || strings.ContainsAny(value, "\\") {
			return ErrSiteInvalid
		}
		parsed, err := url.Parse(value)
		if err != nil || parsed.User != nil || parsed.Fragment != "" || parsed.RawQuery != "" {
			return ErrSiteInvalid
		}
		if parsed.IsAbs() {
			if parsed.Scheme != "https" || parsed.Hostname() == "" || parsed.Opaque != "" {
				return ErrSiteInvalid
			}
		} else if !strings.HasPrefix(value, "/") || strings.HasPrefix(value, "//") || parsed.Host != "" || path.Clean(parsed.Path) != parsed.Path {
			return ErrSiteInvalid
		}
	}
	if brand.ThemeDefaults != nil {
		encoded, err := common.Marshal(brand.ThemeDefaults)
		if err != nil || validateThemeDefaults(string(encoded)) != nil {
			return ErrSiteInvalid
		}
	}
	return nil
}

func GetSiteByID(id int) (*Site, error) {
	if id <= 0 {
		return nil, gorm.ErrRecordNotFound
	}
	var site Site
	err := DB.First(&site, id).Error
	return &site, err
}

func GetSiteByDomain(host string) (*Site, error) {
	domain, err := NormalizeSiteDomain(host)
	if err != nil {
		return nil, err
	}
	var site Site
	err = DB.Where("domain = ?", domain).First(&site).Error
	return &site, err
}

func CheckSiteEnabled(db *gorm.DB, siteID int) error {
	if siteID == 0 {
		return nil
	}
	if siteID < 0 || db == nil {
		return ErrSiteUnavailable
	}
	var count int64
	if err := db.Model(&Site{}).Where("id = ? AND status = ?", siteID, SiteStatusEnabled).Count(&count).Error; err != nil {
		return err
	}
	if count != 1 {
		return ErrSiteUnavailable
	}
	return nil
}

type SiteCreateInput struct {
	RequestID        string    `json:"request_id"`
	Domain           string    `json:"domain"`
	Name             string    `json:"name"`
	AdminUsername    string    `json:"admin_username"`
	AdminPassword    string    `json:"admin_password"`
	AdminDisplayName string    `json:"admin_display_name"`
	AdminEmail       string    `json:"admin_email"`
	Brand            SiteBrand `json:"brand"`
}

// CreateSite provisions only a new organization root. Binding an existing
// organization would require a separate, explicit resource migration workflow.
func CreateSite(actorID, actorSiteID int, input SiteCreateInput) (*Site, error) {
	if actorSiteID != 0 || actorID <= 0 {
		return nil, ErrSiteForbidden
	}
	domain, err := NormalizeSiteDomain(input.Domain)
	if err != nil || IsMainSiteHost(domain) {
		return nil, ErrSiteInvalid
	}
	input.Domain, input.Name = domain, strings.TrimSpace(input.Name)
	input.AdminUsername, input.AdminDisplayName = strings.TrimSpace(input.AdminUsername), strings.TrimSpace(input.AdminDisplayName)
	input.AdminEmail = NormalizeEmail(input.AdminEmail)
	if input.AdminDisplayName == "" {
		input.AdminDisplayName = input.AdminUsername
	}
	if input.Name == "" || !utf8.ValidString(input.Name) || utf8.RuneCountInString(input.Name) > 128 || strings.IndexFunc(input.Name, unicode.IsControl) >= 0 ||
		input.AdminUsername == "" || !utf8.ValidString(input.AdminUsername) || utf8.RuneCountInString(input.AdminUsername) > UserNameMaxLength || strings.IndexFunc(input.AdminUsername, unicode.IsControl) >= 0 ||
		!utf8.ValidString(input.AdminDisplayName) || utf8.RuneCountInString(input.AdminDisplayName) > 20 || strings.IndexFunc(input.AdminDisplayName, unicode.IsControl) >= 0 ||
		ValidateSiteBrand(input.Brand) != nil {
		return nil, ErrSiteInvalid
	}
	if err := common.ValidateNewAccountPassword(input.AdminPassword); err != nil {
		return nil, err
	}
	if input.AdminEmail != "" {
		address, err := mail.ParseAddress(input.AdminEmail)
		if err != nil || address.Address != input.AdminEmail || len(input.AdminEmail) > 50 {
			return nil, ErrSiteInvalid
		}
	}
	if len(input.RequestID) < 16 || len(input.RequestID) > 128 {
		return nil, ErrSiteInvalid
	}
	for _, ch := range input.RequestID {
		if !(ch >= 'a' && ch <= 'z' || ch >= 'A' && ch <= 'Z' || ch >= '0' && ch <= '9' || ch == '-' || ch == '_') {
			return nil, ErrSiteInvalid
		}
	}
	requestHash := fmt.Sprintf("%x", sha256.Sum256([]byte(input.RequestID)))
	payload, err := common.Marshal(input)
	if err != nil {
		return nil, err
	}
	// A keyed digest permits exact replay comparison without storing a password
	// or an unkeyed verifier that would enable offline password guessing.
	payloadHash := common.GenerateHMACWithKey([]byte("site-create-v1:"+common.SessionSecret), string(payload))
	brandJSON, err := common.Marshal(input.Brand)
	if err != nil {
		return nil, err
	}
	var site Site
	err = DB.Transaction(func(tx *gorm.DB) error {
		if err := lockAccountHierarchy(tx); err != nil {
			return err
		}
		var actor User
		if err := lockForUpdate(tx).First(&actor, actorID).Error; err != nil {
			return err
		}
		if actor.SiteID != 0 || actor.Role != common.RoleRootUser || actor.Status != common.UserStatusEnabled {
			return ErrSiteForbidden
		}
		err := tx.Where("creator_user_id = ? AND create_request_hash = ?", actorID, requestHash).First(&site).Error
		if err == nil {
			if site.CreatePayloadHash != payloadHash {
				return ErrSiteRequestConflict
			}
			return nil
		}
		if !errors.Is(err, gorm.ErrRecordNotFound) {
			return err
		}
		var existing int64
		if err := tx.Model(&Site{}).Where("domain = ?", domain).Count(&existing).Error; err != nil {
			return err
		}
		if existing > 0 {
			return ErrSiteDomainTaken
		}
		now := common.GetTimestamp()
		site = Site{Domain: domain, Name: input.Name, Status: SiteStatusEnabled, Revision: 1, BrandJSON: string(brandJSON),
			CreatorUserID: actorID, CreateRequestHash: requestHash, CreatePayloadHash: payloadHash, CreatedAt: now, UpdatedAt: now}
		if err := tx.Create(&site).Error; err != nil {
			return err
		}
		admin := User{Username: input.AdminUsername, Password: input.AdminPassword, DisplayName: input.AdminDisplayName,
			Email: input.AdminEmail, Role: common.RoleAdminUser, SiteID: site.ID, OrganizationName: input.Name,
			Status: common.UserStatusEnabled, Group: "default", AuthVersion: 1}
		admin.SetSetting(dto.UserSetting{SidebarModules: generateDefaultSidebarConfigForRole(common.RoleAdminUser)})
		if err := admin.InsertWithTx(tx, 0); err != nil {
			return err
		}
		// Managed provisioning has no public registration or referral grant.
		if err := tx.Model(&admin).UpdateColumn("quota", 0).Error; err != nil {
			return err
		}
		site.AdminUserID = admin.Id
		if err := tx.Model(&site).UpdateColumn("admin_user_id", admin.Id).Error; err != nil {
			return err
		}
		view, err := site.View(true)
		if err != nil {
			return err
		}
		after, err := common.Marshal(view)
		if err != nil {
			return err
		}
		return tx.Create(&SiteAudit{SiteID: site.ID, Revision: site.Revision, ActorUserID: actorID, ActorSiteID: 0,
			Action: "site.create", BeforeJSON: "{}", AfterJSON: string(after), CreatedAt: now}).Error
	})
	return &site, err
}

type SiteUpdateInput struct {
	ExpectedRevision int64      `json:"expected_revision"`
	Name             *string    `json:"name,omitempty"`
	Status           *string    `json:"status,omitempty"`
	Brand            *SiteBrand `json:"brand,omitempty"`
}

func UpdateSite(actorID, actorSiteID, siteID int, input SiteUpdateInput) (*Site, error) {
	if actorID <= 0 || siteID <= 0 || input.ExpectedRevision <= 0 || (input.Name == nil && input.Status == nil && input.Brand == nil) {
		return nil, ErrSiteInvalid
	}
	if input.Name != nil {
		name := strings.TrimSpace(*input.Name)
		if name == "" || !utf8.ValidString(name) || utf8.RuneCountInString(name) > 128 || strings.IndexFunc(name, unicode.IsControl) >= 0 {
			return nil, ErrSiteInvalid
		}
		input.Name = &name
	}
	if input.Status != nil && *input.Status != SiteStatusEnabled && *input.Status != SiteStatusDisabled {
		return nil, ErrSiteInvalid
	}
	if input.Brand != nil && ValidateSiteBrand(*input.Brand) != nil {
		return nil, ErrSiteInvalid
	}
	var site Site
	err := DB.Transaction(func(tx *gorm.DB) error {
		// Share the account-management fence so administrator identity changes
		// cannot race the authorization of a site mutation.
		if err := lockAccountHierarchy(tx); err != nil {
			return err
		}
		var actor User
		if err := lockForUpdate(tx).First(&actor, actorID).Error; err != nil {
			return err
		}
		if err := lockForUpdate(tx).First(&site, siteID).Error; err != nil {
			return err
		}
		platform := actorSiteID == 0 && actor.SiteID == 0 && actor.Role == common.RoleRootUser
		manager := actorSiteID == site.ID && actor.SiteID == site.ID && actor.Id == site.AdminUserID && actor.Role == common.RoleAdminUser && site.Status == SiteStatusEnabled
		if actor.Status != common.UserStatusEnabled || (!platform && !manager) || (!platform && (input.Name != nil || input.Status != nil)) {
			return ErrSiteForbidden
		}
		if site.Revision != input.ExpectedRevision || site.Revision >= siteMaxRevision {
			return ErrSiteRevisionConflict
		}
		before, err := site.View(true)
		if err != nil {
			return err
		}
		if input.Name != nil {
			site.Name = *input.Name
		}
		if input.Status != nil {
			site.Status = *input.Status
		}
		if input.Brand != nil {
			encoded, err := common.Marshal(input.Brand)
			if err != nil {
				return err
			}
			site.BrandJSON = string(encoded)
		}
		site.Revision++
		site.UpdatedAt = common.GetTimestamp()
		result := tx.Model(&Site{}).Where("id = ? AND revision = ?", site.ID, input.ExpectedRevision).Updates(map[string]any{
			"name": site.Name, "status": site.Status, "brand_json": site.BrandJSON, "revision": site.Revision, "updated_at": site.UpdatedAt,
		})
		if result.Error != nil {
			return result.Error
		}
		if result.RowsAffected != 1 {
			return ErrSiteRevisionConflict
		}
		after, err := site.View(true)
		if err != nil {
			return err
		}
		beforeJSON, err := common.Marshal(before)
		if err != nil {
			return err
		}
		afterJSON, err := common.Marshal(after)
		if err != nil {
			return err
		}
		action := "site.update"
		if !platform {
			action = "site.brand.update"
		}
		return tx.Create(&SiteAudit{SiteID: site.ID, Revision: site.Revision, ActorUserID: actorID, ActorSiteID: actorSiteID,
			Action: action, BeforeJSON: string(beforeJSON), AfterJSON: string(afterJSON), CreatedAt: site.UpdatedAt}).Error
	})
	return &site, err
}

func ListSites(actorID, actorSiteID int, page *common.PageInfo) ([]Site, int64, error) {
	if page == nil || page.Page < 1 || page.Page > 1000000 || page.PageSize < 1 || page.PageSize > 100 {
		return nil, 0, ErrSiteInvalid
	}
	var actor User
	if actorSiteID != 0 || DB.First(&actor, actorID).Error != nil || actor.SiteID != 0 || actor.Role != common.RoleRootUser || actor.Status != common.UserStatusEnabled {
		return nil, 0, ErrSiteForbidden
	}
	var total int64
	var sites []Site
	if err := DB.Model(&Site{}).Count(&total).Error; err != nil {
		return nil, 0, err
	}
	err := DB.Order("id DESC").Offset(page.GetStartIdx()).Limit(page.GetPageSize()).Find(&sites).Error
	return sites, total, err
}
