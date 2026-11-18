package controller

import (
	"bytes"
	"errors"
	"image"
	_ "image/jpeg"
	"image/png"
	"io"
	"net/http"
	"slices"
	"strconv"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
	"github.com/gin-gonic/gin"
)

const maxSiteImageBytes = 2 << 20

var (
	errBrandImageTooLarge = errors.New("brand image exceeds size limit")
	errBrandImageInvalid  = errors.New("brand image must be a valid PNG or JPEG within the dimension limit")
)

// Bound the encoded output as well as the input: a small JPEG can become a
// much larger PNG. Only the regenerated image, never the original, is served.
type siteImageBuffer struct{ bytes.Buffer }

func (b *siteImageBuffer) Write(p []byte) (int, error) {
	if len(p) > maxSiteImageBytes-b.Len() {
		return 0, errBrandImageTooLarge
	}
	return b.Buffer.Write(p)
}

func normalizeSiteImage(data []byte) ([]byte, error) {
	if len(data) > maxSiteImageBytes {
		return nil, errBrandImageTooLarge
	}
	contentType := http.DetectContentType(data)
	if contentType != "image/png" && contentType != "image/jpeg" {
		return nil, errBrandImageInvalid
	}
	r := bytes.NewReader(data)
	config, _, err := image.DecodeConfig(r)
	if err != nil || config.Width < 1 || config.Height < 1 || config.Width > 4096 || config.Height > 4096 || config.Width*config.Height > 4<<20 {
		return nil, errBrandImageInvalid
	}
	r.Reset(data)
	img, _, err := image.Decode(r)
	if err != nil {
		return nil, errBrandImageInvalid
	}
	var output siteImageBuffer
	if err := png.Encode(&output, img); err != nil {
		return nil, err
	}
	return output.Bytes(), nil
}

// Both transports use the same strict JSON contract. Multipart adds a bounded
// set of image parts; a selection is persisted only by the final save.
func decodeBrandUpdate(c *gin.Context, target any, fileFields []string, fields ...string) (map[string][]byte, bool) {
	if c.ContentType() != "multipart/form-data" {
		return nil, decodeSiteRequest(c, target, fields...)
	}
	c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, int64(len(fileFields)*maxSiteImageBytes+64<<10))
	reader, err := c.Request.MultipartReader()
	if err != nil {
		writeSiteError(c, model.ErrSiteInvalid)
		return nil, false
	}
	var payload []byte
	images := make(map[string][]byte, len(fileFields))
	for {
		part, err := reader.NextRawPart()
		if err == io.EOF {
			break
		}
		if err != nil {
			writeSiteError(c, model.ErrSiteInvalid)
			return nil, false
		}
		name := part.FormName()
		if name == "payload" && part.FileName() == "" && payload == nil {
			payload, err = io.ReadAll(io.LimitReader(part, (16<<10)+1))
			if err != nil || len(payload) == 0 || len(payload) > 16<<10 {
				writeSiteError(c, model.ErrSiteInvalid)
				return nil, false
			}
			continue
		}
		if !slices.Contains(fileFields, name) || images[name] != nil || part.FileName() == "" {
			writeSiteError(c, model.ErrSiteInvalid)
			return nil, false
		}
		raw, err := io.ReadAll(io.LimitReader(part, maxSiteImageBytes+1))
		if err != nil {
			writeSiteError(c, model.ErrSiteInvalid)
			return nil, false
		}
		images[name], err = normalizeSiteImage(raw)
		if err != nil {
			writeSiteError(c, err)
			return nil, false
		}
	}
	if err := decodeSitePayload(payload, target, fields); err != nil {
		writeSiteError(c, err)
		return nil, false
	}
	return images, true
}

func GetMainSiteBrand(c *gin.Context) {
	brand, err := model.GetMainSiteBrand()
	if err != nil {
		writeSiteError(c, err)
		return
	}
	common.ApiSuccess(c, brand)
}

func UpdateMainSiteBrand(c *gin.Context) {
	var input struct {
		ExpectedRevision *int64  `json:"expected_revision"`
		Logo             *string `json:"logo"`
	}
	images, ok := decodeBrandUpdate(c, &input, []string{"logo"}, "expected_revision", "logo")
	if !ok {
		return
	}
	if input.ExpectedRevision == nil || input.Logo == nil {
		writeSiteError(c, model.ErrSiteInvalid)
		return
	}
	brand, err := model.UpdateMainSiteLogo(c.GetInt("id"), *input.ExpectedRevision, *input.Logo, images["logo"])
	if err != nil {
		writeSiteError(c, err)
		return
	}
	common.ApiSuccess(c, brand)
}

func GetSiteBrandAsset(c *gin.Context) {
	siteID, ok := siteRequestID(c)
	if !ok {
		return
	}
	// The optional target parameter exists only on the main-site, root-session
	// preview route. The anonymous handler always gets its tenant from Host.
	if target := c.Param("id"); target != "" {
		if siteID != 0 || c.GetInt("role") != common.RoleRootUser {
			writeSiteError(c, model.ErrSiteForbidden)
			return
		}
		parsed, err := strconv.Atoi(target)
		if err != nil || parsed < 1 {
			writeSiteError(c, model.ErrSiteInvalid)
			return
		}
		siteID = parsed
	}
	c.Header("Cache-Control", "private, no-store")
	version, err := strconv.ParseInt(c.Param("version"), 10, 64)
	if err != nil || version < 1 {
		c.Status(http.StatusNotFound)
		return
	}
	data, err := model.GetCurrentSiteAsset(siteID, c.Param("kind"), version)
	if err != nil {
		writeSiteError(c, err)
		return
	}
	c.Header("X-Content-Type-Options", "nosniff")
	c.Header("Cross-Origin-Resource-Policy", "same-origin")
	c.Data(http.StatusOK, "image/png", data)
}
