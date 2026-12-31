package controller

import (
	"bytes"
	"errors"
	"image"
	_ "image/jpeg"
	_ "image/png"
	"io"
	"net/http"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/middleware"
	"github.com/QuantumNous/new-api/model"
	"github.com/gin-gonic/gin"
	_ "golang.org/x/image/webp"
	"gorm.io/gorm"
)

var (
	errCanvasImage    = errors.New("choose a PNG, JPEG or WebP image up to 8192 pixels per side and 25 megapixels in total")
	errCanvasMedia    = errors.New("choose a supported image or video file")
	errCanvasVideo    = errors.New("choose an MP4 or WebM video up to 10 MiB")
	errCanvasSize     = errors.New("image exceeds 10 MiB")
	canvasDecodeSlots = make(chan struct{}, 2)
)

func writeCanvasError(c *gin.Context, err error) {
	status, code, message := http.StatusInternalServerError, "CANVAS_ERROR", "Unable to access the canvas"
	switch {
	case errors.Is(err, model.ErrCanvasConflict):
		status, code, message = http.StatusConflict, "CANVAS_CONFLICT", model.ErrCanvasConflict.Error()
	case errors.Is(err, model.ErrCanvasMissing):
		status, code, message = http.StatusBadRequest, "CANVAS_ASSET_MISSING", model.ErrCanvasMissing.Error()
	case errors.Is(err, model.ErrCanvasInvalid):
		status, code, message = http.StatusBadRequest, "CANVAS_INVALID", model.ErrCanvasInvalid.Error()
	case errors.Is(err, model.ErrCanvasFull):
		status, code, message = http.StatusRequestEntityTooLarge, "CANVAS_STORAGE_FULL", model.ErrCanvasFull.Error()
	case errors.Is(err, errCanvasImage):
		status, code, message = http.StatusBadRequest, "CANVAS_INVALID_IMAGE", errCanvasImage.Error()
	case errors.Is(err, errCanvasMedia):
		status, code, message = http.StatusBadRequest, "CANVAS_INVALID_MEDIA", errCanvasMedia.Error()
	case errors.Is(err, errCanvasVideo):
		status, code, message = http.StatusBadRequest, "CANVAS_INVALID_VIDEO", errCanvasVideo.Error()
	case errors.Is(err, errCanvasSize):
		status, code, message = http.StatusRequestEntityTooLarge, "CANVAS_IMAGE_TOO_LARGE", errCanvasSize.Error()
	case errors.Is(err, gorm.ErrRecordNotFound):
		status, code, message = http.StatusNotFound, "CANVAS_NOT_FOUND", "Image not found"
	case errors.Is(err, model.ErrUserSessionInactive):
		status, code, message = http.StatusUnauthorized, "CANVAS_SESSION_REQUIRED", "Sign in again"
	}
	c.JSON(status, gin.H{"success": false, "code": code, "message": message})
}

func GetCanvas(c *gin.Context) {
	identity, _ := middleware.GetSessionAuthIdentity(c)
	doc, err := model.GetCanvas(c.Request.Context(), identity)
	if err != nil {
		writeCanvasError(c, err)
		return
	}
	var raw common.RawMessage
	if doc.Revision > 0 {
		raw = common.RawMessage(doc.Document)
	}
	common.ApiSuccess(c, gin.H{"revision": doc.Revision, "document": raw})
}

func SaveCanvas(c *gin.Context) {
	body, err := io.ReadAll(http.MaxBytesReader(c.Writer, c.Request.Body, model.MaxCanvasDocumentBytes+1024))
	if err != nil || c.ContentType() != "application/json" {
		writeCanvasError(c, model.ErrCanvasInvalid)
		return
	}
	fields, err := common.UnmarshalJSONObjectStrict(body)
	var revision *int64
	if err != nil || len(fields) != 2 || common.Unmarshal(fields["revision"], &revision) != nil || revision == nil {
		writeCanvasError(c, model.ErrCanvasInvalid)
		return
	}
	identity, _ := middleware.GetSessionAuthIdentity(c)
	if err := model.SaveCanvas(c.Request.Context(), identity, *revision, fields["document"]); err != nil {
		writeCanvasError(c, err)
		return
	}
	common.ApiSuccess(c, gin.H{"revision": *revision + 1})
}

func GetCanvasAsset(c *gin.Context) {
	identity, _ := middleware.GetSessionAuthIdentity(c)
	asset, err := model.GetCanvasAsset(c.Request.Context(), identity, c.Param("id"))
	if err != nil {
		writeCanvasError(c, err)
		return
	}
	c.Header("X-Content-Type-Options", "nosniff")
	c.Header("Cross-Origin-Resource-Policy", "same-origin")
	c.Header("Content-Security-Policy", "default-src 'none'; sandbox")
	c.Data(http.StatusOK, asset.MediaType, asset.Content)
}

func UploadCanvasAsset(c *gin.Context) {
	c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, model.MaxCanvasAssetBytes+64<<10)
	reader, err := c.Request.MultipartReader()
	if err != nil {
		writeCanvasError(c, errCanvasImage)
		return
	}
	part, err := reader.NextRawPart()
	if err != nil || part.FormName() != "file" || part.FileName() == "" {
		writeCanvasError(c, errCanvasImage)
		return
	}
	data, err := io.ReadAll(io.LimitReader(part, model.MaxCanvasAssetBytes+1))
	if len(data) > model.MaxCanvasAssetBytes {
		writeCanvasError(c, errCanvasSize)
		return
	}
	if err != nil {
		writeCanvasError(c, errCanvasImage)
		return
	}
	if _, err := reader.NextRawPart(); err != io.EOF {
		writeCanvasError(c, errCanvasImage)
		return
	}
	mediaType, err := validateCanvasMedia(c.Request, data)
	if err != nil {
		writeCanvasError(c, err)
		return
	}
	identity, _ := middleware.GetSessionAuthIdentity(c)
	id, err := model.StoreCanvasAsset(c.Request.Context(), identity, mediaType, data)
	if err != nil {
		writeCanvasError(c, err)
		return
	}
	common.ApiSuccess(c, gin.H{"id": id})
}

// Keep the original full-resolution bytes for editing and downloads. Ignore
// client-provided names and content types. Bound memory before full decoding.
func validateCanvasImage(req *http.Request, data []byte) (string, error) {
	mime := http.DetectContentType(data)
	if mime != "image/png" && mime != "image/jpeg" && mime != "image/webp" {
		return "", errCanvasImage
	}
	r := bytes.NewReader(data)
	cfg, format, err := image.DecodeConfig(r)
	if err != nil || mime != "image/"+format || cfg.Width < 1 || cfg.Height < 1 || cfg.Width > 8192 || cfg.Height > 8192 || cfg.Width*cfg.Height > 25_000_000 {
		return "", errCanvasImage
	}
	select {
	case canvasDecodeSlots <- struct{}{}:
		defer func() { <-canvasDecodeSlots }()
	case <-req.Context().Done():
		return "", req.Context().Err()
	}
	r.Reset(data)
	if _, _, err := image.Decode(r); err != nil {
		return "", errCanvasImage
	}
	return mime, nil
}

func validateCanvasMedia(req *http.Request, data []byte) (string, error) {
	if mime, err := validateCanvasImage(req, data); err == nil {
		return mime, nil
	}
	if len(data) < 16 || len(data) > model.MaxCanvasAssetBytes {
		return "", errCanvasVideo
	}
	mime := http.DetectContentType(data)
	if mime == "application/octet-stream" && len(data) >= 12 && bytes.Equal(data[4:8], []byte("ftyp")) {
		mime = "video/mp4"
	}
	if mime == "application/octet-stream" && bytes.HasPrefix(data, []byte{0x1a, 0x45, 0xdf, 0xa3}) {
		mime = "video/webm"
	}
	if mime != "video/mp4" && mime != "video/webm" {
		return "", errCanvasMedia
	}
	return mime, nil
}
