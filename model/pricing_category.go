package model

import (
	"net/http"
	"slices"
	"strings"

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

// Directional declarations take precedence over channel-wide endpoints,
// legacy tags and pricing hints. The single category is a display grouping,
// never a replacement for the two independent sets of modalities.
func (p *Pricing) category(plugins *jsplugin.RoutingGeneration, usageModel string) ModelCategory {
	inputs, outputs := p.InputModalities, p.OutputModalities
	mediaInput := slices.ContainsFunc(inputs, func(value string) bool { return value != "text" })
	if len(outputs) > 0 {
		switch {
		case slices.Contains(outputs, "video"):
			return categoryVideo
		case slices.Contains(outputs, "image"):
			return categoryImage
		case len(outputs) > 1:
			return categoryMultimodal
		case outputs[0] == "audio":
			return categoryAudio
		case outputs[0] == "text":
			if mediaInput {
				return categoryMultimodal
			}
			return categoryText
		default:
			return categoryOther
		}
	}

	// A plugin binding is per model, even when the channel also exposes chat.
	// Do not write inferred capabilities into input/output_modalities.
	if declared, ok := plugins.CanonicalModel(usageModel); ok {
		if _, video := plugins.LookupEndpoint(http.MethodPost, "/v1/videos", declared); video {
			return categoryVideo
		}
		if _, image := plugins.LookupEndpoint(http.MethodPost, "/v1/images/generations", declared); image {
			return categoryImage
		}
	}
	if p.VideoPricing != nil {
		return categoryVideo
	}

	// Only direction-specific generation labels are legacy output hints.
	// Generic labels such as "image", "text input" or "chat" are ambiguous.
	multimodal := len(inputs) > 1
	for _, tag := range strings.FieldsFunc(strings.ToLower(p.Tags), func(r rune) bool {
		return strings.ContainsRune(",;|，；", r)
	}) {
		switch strings.TrimSpace(tag) {
		case "video generation", "video-generation", "视频生成", "文生视频", "图生视频":
			return categoryVideo
		case "image generation", "image-generation", "图片生成", "图像生成", "文生图", "图生图", "绘画":
			return categoryImage
		case "audio generation", "audio-generation", "tts", "语音生成":
			return categoryAudio
		case "multimodal", "vision", "image understanding", "video understanding", "多模态", "视觉", "图像理解", "视频理解":
			multimodal = true
		}
	}

	endpoints := p.SupportedEndpointTypes
	if slices.Contains(endpoints, constant.EndpointTypeEmbeddings) ||
		slices.Contains(endpoints, constant.EndpointTypeJinaRerank) {
		return categoryOther
	}
	vars := billingexpr.UsedVars(p.BillingExpr)
	if vars["vo"] {
		return categoryVideo
	}
	// The plugin contract counts generated images separately from input_images.
	if _, images := p.BillingUsageSchema["image_count"]; images || vars["image_count"] || vars["img_o"] {
		return categoryImage
	}

	// A gateway can advertise image generation for every chat model. A
	// dedicated route is a useful legacy category, a mixed set is not.
	if len(endpoints) == 1 {
		switch endpoints[0] {
		case constant.EndpointTypeOpenAIVideo:
			return categoryVideo
		case constant.EndpointTypeImageGeneration:
			return categoryImage
		}
	}
	if multimodal || p.ImageRatio != nil || p.AudioRatio != nil || p.AudioCompletionRatio != nil ||
		vars["img"] || vars["img_cr"] || vars["ai"] || vars["ai_cr"] || vars["ao"] || vars["vi"] || vars["vi_cr"] {
		return categoryMultimodal
	}
	// A single non-text input doesn't establish a second modality or output.
	if mediaInput || len(endpoints) == 0 {
		return categoryOther
	}
	// Retain the legacy conversational grouping only for chat-only routes.
	for _, endpoint := range endpoints {
		switch endpoint {
		case constant.EndpointTypeOpenAI, constant.EndpointTypeOpenAIResponse, constant.EndpointTypeOpenAIResponseCompact,
			constant.EndpointTypeAnthropic, constant.EndpointTypeGemini, constant.EndpointTypeOpenAIAlphaSearch:
		default:
			return categoryOther
		}
	}
	return categoryText
}
