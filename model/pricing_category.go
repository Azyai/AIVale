package model

import (
	"net/http"
	"regexp"
	"slices"
	"strings"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/constant"
	"github.com/QuantumNous/new-api/pkg/billingexpr"
	"github.com/QuantumNous/new-api/pkg/jsplugin"
)

// ModelCategory describes the model's primary use in the catalog, independently
// of its billing unit and the API paths a particular channel supports.
type ModelCategory string

const (
	categoryText       ModelCategory = "text"
	categoryMultimodal ModelCategory = "multimodal"
	categoryImage      ModelCategory = "image"
	categoryAudio      ModelCategory = "audio"
	categoryVideo      ModelCategory = "video"
	categoryOther      ModelCategory = "other"
)

// PricingCategoryCounts includes empty categories so clients can render stable filters.
// The pricing cache already combines all channels and groups for each model name.
func PricingCategoryCounts(pricing []Pricing) map[ModelCategory]int {
	counts := map[ModelCategory]int{
		categoryText: 0, categoryMultimodal: 0, categoryImage: 0,
		categoryAudio: 0, categoryVideo: 0, categoryOther: 0,
	}
	for i := range pricing {
		counts[pricing[i].ModelCategory]++
	}
	return counts
}

// Legacy channels can expose a generation model through just the generic
// OpenAI or Gemini endpoint. Keep these hints local to display classification.
var (
	videoModelName  = regexp.MustCompile(`(^|[-_/])(sora|veo|seedance|kling|viduq?|hailuo|hunyuanvideo|grok-imagine-video|wanx?[0-9.]+-video|t2v|i2v|kf2v|r2v|v2v)([-_.0-9]|$)`)
	imageModelName  = regexp.MustCompile(`(^|[-_/])(seedream|nano-banana|grok-imagine-image|stable-diffusion|midjourney|mj|t2i|i2i|wanx?[0-9.]+-image|gemini-[^/]*-image)([-_.0-9]|$)`)
	audioModelName  = regexp.MustCompile(`(^|[-_/])(whisper|tts|transcribe|suno_music|sensevoice)([-_.0-9]|$)`)
	visionModelName = regexp.MustCompile(`(^|[-_/])(vl|vision)([-_.0-9]|$)`)
)

func (p *Pricing) category(plugins *jsplugin.RoutingGeneration, usageModel string) ModelCategory {
	endpoints := p.SupportedEndpointTypes
	if p.VideoPricing != nil || slices.Contains(endpoints, constant.EndpointTypeOpenAIVideo) {
		return categoryVideo
	}
	// One plugin can serve both image and video models. Match the individual
	// protocol binding, including the declared target of a channel alias.
	if declared, ok := plugins.CanonicalModel(usageModel); ok {
		if _, video := plugins.LookupEndpoint(http.MethodPost, "/v1/videos", declared); video {
			return categoryVideo
		}
		if _, image := plugins.LookupEndpoint(http.MethodPost, "/v1/images/generations", declared); image {
			return categoryImage
		}
	}
	if slices.Contains(endpoints, constant.EndpointTypeImageGeneration) {
		return categoryImage
	}

	var text, multimodal bool
	for _, tag := range strings.FieldsFunc(strings.ToLower(p.Tags), func(r rune) bool {
		return strings.ContainsRune(",;|，；", r)
	}) {
		switch strings.TrimSpace(tag) {
		case "video", "video generation", "video-generation", "视频", "视频生成", "文生视频", "图生视频":
			return categoryVideo
		case "image", "image generation", "image-generation", "图片", "图像", "图片生成", "图像生成", "文生图", "图生图", "绘画":
			return categoryImage
		case "audio", "audio generation", "audio-generation", "speech", "tts", "音频", "语音生成":
			return categoryAudio
		case "multimodal", "vision", "image understanding", "video understanding", "多模态", "视觉", "图像理解", "视频理解":
			multimodal = true
		case "text", "chat", "文本", "对话":
			text = true
		}
	}

	name := strings.ToLower(usageModel)
	if videoModelName.MatchString(name) {
		return categoryVideo
	}
	if common.IsImageGenerationModel(name) || imageModelName.MatchString(name) {
		return categoryImage
	}
	if audioModelName.MatchString(name) {
		return categoryAudio
	}
	if name == "" || slices.Contains(endpoints, constant.EndpointTypeEmbeddings) ||
		slices.Contains(endpoints, constant.EndpointTypeJinaRerank) ||
		strings.Contains(name, "embedding") || strings.Contains(name, "rerank") {
		return categoryOther
	}

	// A separate input price only signals media understanding. Output units
	// can also identify generation models with custom catalog names.
	vars := billingexpr.UsedVars(p.BillingExpr)
	if vars["vo"] {
		return categoryVideo
	}
	if _, images := p.BillingUsageSchema["image_count"]; images || vars["image_count"] || vars["img_o"] {
		return categoryImage
	}
	if multimodal || visionModelName.MatchString(name) || p.ImageRatio != nil || p.AudioRatio != nil || p.AudioCompletionRatio != nil ||
		vars["img"] || vars["img_cr"] || vars["ai"] || vars["ai_cr"] || vars["ao"] || vars["vi"] || vars["vi_cr"] {
		return categoryMultimodal
	}
	for _, endpoint := range endpoints {
		switch endpoint {
		case constant.EndpointTypeOpenAI, constant.EndpointTypeOpenAIResponse, constant.EndpointTypeOpenAIResponseCompact,
			constant.EndpointTypeAnthropic, constant.EndpointTypeGemini:
			return categoryText
		}
	}
	if text {
		return categoryText
	}
	return categoryOther
}
