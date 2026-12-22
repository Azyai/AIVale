package model

import (
	"crypto/sha256"
	"errors"
	"fmt"
	"net"
	"net/mail"
	"net/url"
	"path"
	"slices"
	"strconv"
	"strings"
	"unicode"
	"unicode/utf8"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/relaykit/dto"
	"golang.org/x/net/idna"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
	"gorm.io/gorm/logger"
)

const (
	SiteStatusEnabled        = "enabled"
	SiteStatusDisabled       = "disabled"
	siteMaxRevision          = 1<<53 - 1
	siteMaxImageBytes        = 2 << 20
	siteAssetPrefix          = "/api/site-assets/"
	mainSiteBrandRevisionKey = "SiteBrandRevision"
)

var siteAssetKinds = [...]string{"logo", "favicon", "login_media"}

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

// SiteBrandAsset 保存站点当前引用的 PNG；主站为 0，版本来自同事务提交的品牌修订。
// 三元主键隔离站点、用途和版本。size 使 []byte 在 MySQL 使用 MEDIUMBLOB，
// PostgreSQL 使用 BYTEA，SQLite 使用 BLOB；每图的 2 MiB 上限由写入口执行。
// 替换或移除某个用途时只回收该站该用途的旧字节，历史路径仍保留在审计里。
type SiteBrandAsset struct {
	SiteID  int    `json:"-" gorm:"primaryKey;autoIncrement:false;not null"`
	Kind    string `json:"-" gorm:"primaryKey;type:varchar(16);not null"`
	Version int64  `json:"-" gorm:"primaryKey;autoIncrement:false;type:bigint;not null"`
	PNG     []byte `json:"-" gorm:"size:2097152;not null"`
}

func (SiteBrandAsset) TableName() string { return "site_brand_assets" }

// MainSiteBrand 使用现有 Logo 选项，不在 sites 中插入主站；无修订选项时版本为 0。
type MainSiteBrand struct {
	Logo     string `json:"logo"`
	Revision int64  `json:"revision"`
}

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
	PageVisibility   map[string]bool   `json:"page_visibility,omitempty"`
}

// assetField is only called with a purpose from the server's closed list.
func (brand *SiteBrand) assetField(kind string) *string {
	switch kind {
	case "logo":
		return &brand.Logo
	case "favicon":
		return &brand.Favicon
	case "login_media":
		return &brand.LoginMedia
	default:
		return nil
	}
}

func siteAssetPath(kind string, version int64) string {
	return siteAssetPrefix + kind + "/" + strconv.FormatInt(version, 10)
}

// IsManagedSiteAssetURL identifies reserved references, not just canonical output
// URLs. A host, escaping, query string, or browser-normalized dot segment must
// not let an ordinary URL field mint an asset reference.
func IsManagedSiteAssetURL(value string) bool {
	value = strings.TrimSpace(strings.NewReplacer("\\", "/", "\t", "", "\r", "", "\n", "").Replace(value))
	if i := strings.IndexAny(value, "?#"); i >= 0 {
		value = value[:i]
	}
	if u, err := url.Parse(value); err == nil && u.Opaque == "" && (!u.IsAbs() || u.Host != "") {
		value = u.EscapedPath()
	}
	for range 3 { // account for escaping at the browser, reverse proxy and router
		next, err := url.PathUnescape(value)
		if err != nil || next == value {
			break
		}
		value = next
	}
	clean := path.Clean("/" + strings.ReplaceAll(value, "\\", "/"))
	return strings.Contains(strings.ToLower(clean)+"/", siteAssetPrefix)
}

func validateSiteBrandReferences(before, after SiteBrand) error {
	for _, kind := range siteAssetKinds {
		old, next := *before.assetField(kind), *after.assetField(kind)
		if next != old && IsManagedSiteAssetURL(next) {
			return ErrSiteInvalid
		}
	}
	return nil
}

// replaceSiteAsset runs under the owner's write fence. An untouched slot keeps
// its original version even across many unrelated brand/metadata revisions.
func replaceSiteAsset(tx *gorm.DB, siteID int, kind string, revision int64, old, next string, png []byte) (string, error) {
	if png == nil && (next == old || !IsManagedSiteAssetURL(old)) {
		return next, nil
	}
	if png != nil {
		asset := SiteBrandAsset{SiteID: siteID, Kind: kind, Version: revision, PNG: png}
		if err := tx.Session(&gorm.Session{Logger: logger.Discard}).Create(&asset).Error; err != nil {
			return "", err
		}
		next = siteAssetPath(kind, revision)
	}
	// Historical bytes are not public. Keep just the current version per slot
	// (at most three 2 MiB images per subsite, one on the main site).
	err := tx.Where("site_id = ? AND kind = ? AND version < ?", siteID, kind, revision).Delete(&SiteBrandAsset{}).Error
	return next, err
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

// A registered domain must be reachable through the subsite branch of ResolveSite.
// Apply the same reservation rules on creation and on a domain change.
func normalizeSubsiteDomain(raw string) (string, error) {
	domain, err := NormalizeSiteDomain(raw)
	if err != nil || IsMainSiteHost(domain) {
		return "", ErrSiteInvalid
	}
	return domain, nil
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
	for page := range brand.PageVisibility {
		switch page {
		case "aitoken", "model-library", "workbench", "agent-scheduling", "datasets", "knowledge", "compute":
		default:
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
	domain, err := normalizeSubsiteDomain(input.Domain)
	if err != nil {
		return nil, err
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
		ValidateSiteBrand(input.Brand) != nil || validateSiteBrandReferences(SiteBrand{}, input.Brand) != nil {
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
	ExpectedRevision  int64             `json:"expected_revision"`
	Name              *string           `json:"name,omitempty"`
	Domain            *string           `json:"domain,omitempty"`
	Status            *string           `json:"status,omitempty"`
	Brand             *SiteBrand        `json:"brand,omitempty"`
	Images            map[string][]byte `json:"-"` // trusted decoder output only; never bound from JSON
	PageVisibilitySet bool              `json:"-"` // includes an explicit null in the decoded brand
}

func UpdateSite(actorID, actorSiteID, siteID int, input SiteUpdateInput) (*Site, error) {
	if actorID <= 0 || siteID <= 0 || input.ExpectedRevision <= 0 || (input.Name == nil && input.Domain == nil && input.Status == nil && input.Brand == nil && len(input.Images) == 0) {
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
	for kind, png := range input.Images {
		if !slices.Contains(siteAssetKinds[:], kind) || len(png) == 0 || len(png) > siteMaxImageBytes {
			return nil, ErrSiteInvalid
		}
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
		editsPageVisibility := input.PageVisibilitySet || input.Brand != nil && input.Brand.PageVisibility != nil
		if actor.Status != common.UserStatusEnabled || (!platform && !manager) || (!platform && (input.Name != nil || input.Domain != nil || input.Status != nil || editsPageVisibility)) {
			return ErrSiteForbidden
		}
		if site.Revision != input.ExpectedRevision || site.Revision >= siteMaxRevision {
			return ErrSiteRevisionConflict
		}
		before, err := site.View(true)
		if err != nil {
			return err
		}
		if input.Domain != nil {
			domain, err := normalizeSubsiteDomain(*input.Domain)
			if err != nil {
				return err
			}
			if domain != site.Domain {
				var taken int64
				if err := tx.Model(&Site{}).Where("domain = ? AND id <> ?", domain, site.ID).Count(&taken).Error; err != nil {
					return err
				}
				if taken > 0 {
					return ErrSiteDomainTaken
				}
				site.Domain = domain
			}
		}
		if input.Name != nil {
			site.Name = *input.Name
		}
		if input.Status != nil {
			site.Status = *input.Status
		}
		if input.Brand != nil || len(input.Images) > 0 {
			brand := before.Brand
			if input.Brand != nil {
				brand = *input.Brand
				if !editsPageVisibility {
					brand.PageVisibility = before.Brand.PageVisibility
				}
				if err := validateSiteBrandReferences(before.Brand, brand); err != nil {
					return err
				}
			}
			for _, kind := range siteAssetKinds {
				ref := brand.assetField(kind)
				*ref, err = replaceSiteAsset(tx, site.ID, kind, site.Revision+1, *before.Brand.assetField(kind), *ref, input.Images[kind])
				if err != nil {
					return err
				}
			}
			encoded, err := common.Marshal(brand)
			if err != nil {
				return err
			}
			site.BrandJSON = string(encoded)
		}
		site.Revision++
		site.UpdatedAt = common.GetTimestamp()
		result := tx.Model(&Site{}).Where("id = ? AND revision = ?", site.ID, input.ExpectedRevision).Updates(map[string]any{
			"domain": site.Domain, "name": site.Name, "status": site.Status, "brand_json": site.BrandJSON, "revision": site.Revision, "updated_at": site.UpdatedAt,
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

// GetCurrentSiteAsset resolves only the exact path in the matching brand slot.
// Read the reference, enabled status and bytes in one DB statement: even on
// READ COMMITTED a concurrent change cannot mix two revisions or two sites.
func GetCurrentSiteAsset(siteID int, kind string, version int64) ([]byte, error) {
	if siteID < 0 || version <= 0 || version > siteMaxRevision || !slices.Contains(siteAssetKinds[:], kind) || (siteID == 0 && kind != "logo") {
		return nil, gorm.ErrRecordNotFound
	}
	var row struct {
		PNG       []byte
		Kind      string
		Logo      string
		Status    string
		BrandJSON string
	}
	query := DB.Model(&SiteBrandAsset{}).Where("site_brand_assets.site_id = ? AND site_brand_assets.kind = ? AND site_brand_assets.version = ?", siteID, kind, version)
	if siteID == 0 {
		// A managed main-site upload always writes its Logo option in the same
		// transaction. A missing option must not publish orphaned bytes via cache.
		logo := DB.Model(&Option{}).Select("value").Where(&Option{Key: "Logo"})
		query = query.Select("site_brand_assets.png, site_brand_assets.kind, (?) AS logo", logo)
	} else {
		query = query.Select("site_brand_assets.png, site_brand_assets.kind, sites.status, sites.brand_json").
			Joins("JOIN sites ON sites.id = site_brand_assets.site_id").Where("sites.status = ?", SiteStatusEnabled)
	}
	if err := query.Take(&row).Error; err != nil {
		return nil, err
	}
	ref := row.Logo
	if siteID != 0 {
		if row.Status != SiteStatusEnabled {
			return nil, gorm.ErrRecordNotFound
		}
		brand, err := (&Site{BrandJSON: row.BrandJSON}).GetBrand()
		if err != nil {
			return nil, err
		}
		ref = *brand.assetField(kind)
	}
	if row.Kind != kind || ref != siteAssetPath(kind, version) || len(row.PNG) == 0 || len(row.PNG) > siteMaxImageBytes {
		return nil, gorm.ErrRecordNotFound
	}
	return row.PNG, nil
}

func GetMainSiteBrand() (MainSiteBrand, error) {
	return readMainSiteBrand(DB)
}

func readMainSiteBrand(db *gorm.DB) (MainSiteBrand, error) {
	var options []Option
	if err := db.Where(map[string]any{"key": []string{"Logo", mainSiteBrandRevisionKey}}).Find(&options).Error; err != nil {
		return MainSiteBrand{}, err
	}
	common.OptionMapRWMutex.RLock()
	brand := MainSiteBrand{Logo: common.Logo}
	common.OptionMapRWMutex.RUnlock()
	for _, opt := range options {
		switch opt.Key {
		case "Logo":
			brand.Logo = opt.Value // an explicitly empty option overrides the default
		case mainSiteBrandRevisionKey:
			n, err := strconv.ParseInt(opt.Value, 10, 64)
			if err != nil || n < 0 || n > siteMaxRevision || strconv.FormatInt(n, 10) != opt.Value {
				return MainSiteBrand{}, ErrSiteInvalid
			}
			brand.Revision = n
		default:
			// Some collations can match a noncanonical option key.
			return MainSiteBrand{}, ErrSiteInvalid
		}
	}
	return brand, nil
}

func (brand MainSiteBrand) auditJSON() (string, error) {
	// Legacy Logo options can be arbitrary data URLs or signed external links.
	// Retain a comparable reference, not a copy of their bytes or credentials.
	snapshot := struct {
		Revision   int64  `json:"revision"`
		LogoSHA256 string `json:"logo_sha256,omitempty"`
	}{Revision: brand.Revision}
	if brand.Logo != "" {
		snapshot.LogoSHA256 = fmt.Sprintf("%x", sha256.Sum256([]byte(brand.Logo)))
	}
	data, err := common.Marshal(snapshot)
	return string(data), err
}

// UpdateMainSiteLogo accepts the unchanged current Logo or an explicit empty
// value. Only trusted PNG bytes may introduce a new managed URL.
func UpdateMainSiteLogo(actorID int, expectedRevision int64, previousOrEmpty string, png []byte) (MainSiteBrand, error) {
	if actorID <= 0 {
		return MainSiteBrand{}, ErrSiteForbidden
	}
	if expectedRevision < 0 || expectedRevision > siteMaxRevision || (png != nil && (len(png) == 0 || len(png) > siteMaxImageBytes)) {
		return MainSiteBrand{}, ErrSiteInvalid
	}
	var after MainSiteBrand
	err := DB.Session(&gorm.Session{Logger: logger.Discard}).Transaction(func(tx *gorm.DB) error {
		if err := lockAccountHierarchy(tx); err != nil {
			return err
		}
		var actor User
		err := lockForUpdate(tx).Select("id", "site_id", "role", "status").First(&actor, actorID).Error
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return ErrSiteForbidden
		}
		if err != nil {
			return err
		}
		if actor.SiteID != 0 || actor.Role != common.RoleRootUser || actor.Status != common.UserStatusEnabled {
			return ErrSiteForbidden
		}
		before, err := readMainSiteBrand(lockForUpdate(tx))
		if err != nil {
			return err
		}
		if before.Revision != expectedRevision || expectedRevision == siteMaxRevision {
			return ErrSiteRevisionConflict
		}
		if previousOrEmpty != "" && previousOrEmpty != before.Logo {
			return ErrSiteInvalid
		}
		after.Revision = before.Revision + 1
		if before.Revision == 0 {
			if err := tx.Clauses(clause.OnConflict{DoNothing: true}).Create(&Option{Key: mainSiteBrandRevisionKey, Value: "0"}).Error; err != nil {
				return err
			}
		}
		changed := tx.Model(&Option{}).Where(&Option{Key: mainSiteBrandRevisionKey, Value: strconv.FormatInt(expectedRevision, 10)}).
			UpdateColumn("value", strconv.FormatInt(after.Revision, 10))
		if changed.Error != nil {
			return changed.Error
		}
		if changed.RowsAffected != 1 {
			return ErrSiteRevisionConflict
		}
		after.Logo, err = replaceSiteAsset(tx, 0, "logo", after.Revision, before.Logo, previousOrEmpty, png)
		if err != nil {
			return err
		}
		if err := tx.Clauses(clause.OnConflict{Columns: []clause.Column{{Name: "key"}}, DoUpdates: clause.AssignmentColumns([]string{"value"})}).
			Create(&Option{Key: "Logo", Value: after.Logo}).Error; err != nil {
			return err
		}
		beforeJSON, err := before.auditJSON()
		if err != nil {
			return err
		}
		afterJSON, err := after.auditJSON()
		if err != nil {
			return err
		}
		return tx.Create(&SiteAudit{SiteID: 0, Revision: after.Revision, ActorUserID: actorID, ActorSiteID: 0,
			Action: "site.brand.update", BeforeJSON: beforeJSON, AfterJSON: afterJSON, CreatedAt: common.GetTimestamp()}).Error
	})
	if err != nil {
		return MainSiteBrand{}, err
	}
	// Publish both option values together, only after COMMIT. A late publisher
	// cannot overwrite a newer successful edit from this process.
	common.OptionMapRWMutex.Lock()
	defer common.OptionMapRWMutex.Unlock()
	cachedRevision, _ := strconv.ParseInt(common.OptionMap[mainSiteBrandRevisionKey], 10, 64)
	if cachedRevision <= after.Revision {
		if common.OptionMap == nil {
			common.OptionMap = make(map[string]string)
		}
		common.Logo = after.Logo
		common.OptionMap["Logo"] = after.Logo
		common.OptionMap[mainSiteBrandRevisionKey] = strconv.FormatInt(after.Revision, 10)
	}
	return after, nil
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
