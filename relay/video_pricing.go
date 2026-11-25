package relay

import (
	"encoding/json"
	"fmt"
	"math"
	"net/http"
	"strconv"
	"strings"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/constant"
	"github.com/QuantumNous/new-api/dto"
	"github.com/QuantumNous/new-api/pkg/jsplugin"
	"github.com/QuantumNous/new-api/relay/channel"
	relaycommon "github.com/QuantumNous/new-api/relay/common"
	"github.com/QuantumNous/new-api/relay/helper"
	"github.com/QuantumNous/new-api/service"
	"github.com/QuantumNous/new-api/setting/billing_setting"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/QuantumNous/new-api/types"
	"github.com/gin-gonic/gin"
)

func quoteVideoTask(c *gin.Context, info *relaycommon.RelayInfo, adaptor channel.TaskAdaptor, profile billing_setting.VideoPricing) (types.PriceData, *dto.TaskError) {
	requestFields := videoTaskRequestFields(c)
	rawRequestFields, err := rawVideoRequestFields(c)
	if err != nil {
		return types.PriceData{}, videoPricingError("invalid_video_duration", fmt.Errorf("could not read the requested video duration"))
	}
	var requestSeconds int
	for _, fields := range []map[string]any{rawRequestFields, requestFields} {
		seconds, err := videoDuration(fields)
		if err != nil {
			return types.PriceData{}, videoPricingError("invalid_video_duration", err)
		}
		if seconds == 0 {
			continue
		}
		if seconds < profile.MinSeconds || seconds > profile.MaxSeconds {
			return types.PriceData{}, invalidVideoDurationRange(profile)
		}
		if requestSeconds != 0 && requestSeconds != seconds {
			return types.PriceData{}, videoDurationChangedError(requestSeconds, seconds)
		}
		requestSeconds = seconds
	}

	var outbound map[string]any
	if provider, ok := adaptor.(channel.TaskVideoRequestProvider); ok {
		outbound = provider.VideoPricingRequest()
	}
	seconds, err := videoDuration(outbound)
	if err != nil {
		return types.PriceData{}, videoPricingError("invalid_video_duration", err)
	}
	resolution, resolutionIsSize, err := videoResolution(outbound)
	if err != nil {
		return types.PriceData{}, videoPricingError("invalid_video_resolution", err)
	}

	// Explicit provider parameters take precedence over the canonical request.
	// The plugin's declared usage facts can identify nonliteral provider
	// formats, such as pixel sizes that represent resolution classes.
	if seconds == 0 || resolution == "" || resolutionIsSize {
		var facts map[string]any
		if provider, ok := adaptor.(channel.TaskValidatedUsageFactsProvider); ok {
			facts, _ = provider.ExtractUsageFactsValidated(c, info)
		} else if provider, ok := adaptor.(channel.TaskUsageFactsProvider); ok {
			facts = provider.ExtractUsageFacts(c, info)
		}
		if seconds == 0 {
			seconds, err = videoDuration(facts)
			if err != nil {
				return types.PriceData{}, videoPricingError("invalid_video_duration", err)
			}
		}
		if resolution == "" || resolutionIsSize {
			factResolution, isSize, err := videoResolution(facts)
			if err != nil {
				return types.PriceData{}, videoPricingError("invalid_video_resolution", err)
			}
			if factResolution != "" && (resolution == "" || !isSize) {
				resolution = factResolution
			}
		}
	}
	if seconds == 0 {
		seconds = requestSeconds
	}
	if seconds == 0 {
		return types.PriceData{}, videoPricingError("video_duration_required", fmt.Errorf("video duration is required for this model"))
	}
	if seconds < profile.MinSeconds || seconds > profile.MaxSeconds {
		return types.PriceData{}, invalidVideoDurationRange(profile)
	}
	if requestSeconds != 0 && seconds != requestSeconds {
		return types.PriceData{}, videoDurationChangedError(requestSeconds, seconds)
	}
	if resolution == "" {
		resolution, _, err = videoResolution(requestFields)
		if err != nil {
			return types.PriceData{}, videoPricingError("invalid_video_resolution", err)
		}
		if resolution == "" {
			resolution, _, err = videoResolution(rawRequestFields)
			if err != nil {
				return types.PriceData{}, videoPricingError("invalid_video_resolution", err)
			}
		}
	}
	if resolution == "" {
		return types.PriceData{}, videoPricingError("video_resolution_required", fmt.Errorf("video resolution is required for this model"))
	}

	for _, row := range profile.Tiers {
		if row.Resolution != resolution || seconds < row.MinSeconds || seconds > row.MaxSeconds {
			continue
		}
		groupRatio := helper.HandleGroupRatio(c, info)
		quota, err := common.QuotaFromFloatStrict(row.Price * common.QuotaPerUnit * groupRatio.GroupRatio)
		if err != nil {
			return types.PriceData{}, videoPricingError("model_price_error", err)
		}
		free := !operation_setting.GetQuotaSetting().EnableFreeModelPreConsume && (row.Price == 0 || groupRatio.GroupRatio == 0)
		return types.PriceData{
			UsePrice: true, FreeModel: free, ModelPrice: row.Price,
			Quota: quota, QuotaToPreConsume: quota, GroupRatioInfo: groupRatio,
		}, nil
	}
	return types.PriceData{}, videoPricingError("video_price_not_configured", fmt.Errorf("no video price is configured for %s at %d seconds", resolution, seconds))
}

func isVideoPricingTask(c *gin.Context, action string) bool {
	action = strings.ToLower(constant.NormalizeTaskAction(strings.TrimSpace(action)))
	switch action {
	case constant.TaskActionRemix, "video_edit", "video_extension", "generate_video":
		return true
	}
	if strings.HasSuffix(action, "_to_video") {
		return true
	}
	if value, exists := c.Get(jsplugin.ContextKeyProtocolRequest); exists {
		if request, ok := value.(jsplugin.ProtocolRequestContext); ok && request.Protocol == "openai_video" {
			return true
		}
	}
	path := strings.TrimSuffix(c.Request.URL.Path, "/")
	return action == "" && (path == "/v1/videos" || path == "/v1/video/generations")
}

func invalidVideoDurationRange(profile billing_setting.VideoPricing) *dto.TaskError {
	return videoPricingError("video_duration_out_of_range", fmt.Errorf("video duration for this model must be between %d and %d seconds", profile.MinSeconds, profile.MaxSeconds))
}

func videoDurationChangedError(requested, effective int) *dto.TaskError {
	return videoPricingError("invalid_video_duration", fmt.Errorf("requested video duration %d seconds does not match the effective duration %d seconds", requested, effective))
}

func videoPricingError(code string, err error) *dto.TaskError {
	return service.TaskErrorWrapperLocal(err, code, http.StatusBadRequest)
}

func videoTaskRequestFields(c *gin.Context) map[string]any {
	value, _ := c.Get("task_request")
	switch request := value.(type) {
	case map[string]any:
		return request
	case relaycommon.TaskSubmitReq:
		fields := map[string]any{"metadata": request.Metadata}
		if request.Duration != 0 {
			fields["duration"] = request.Duration
		}
		if request.Seconds != "" {
			fields["seconds"] = request.Seconds
		}
		if request.Size != "" {
			fields["size"] = request.Size
		}
		return fields
	default:
		return nil
	}
}

func rawVideoRequestFields(c *gin.Context) (map[string]any, error) {
	if value, exists := c.Get(jsplugin.ContextKeyProtocolRequest); exists {
		if request, ok := value.(jsplugin.ProtocolRequestContext); ok {
			if fields := videoBodyFields(request.Body); fields != nil {
				return fields, nil
			}
		}
	}
	if value, exists := c.Get(jsplugin.ContextKeyRouteRequest); exists {
		if request, ok := value.(jsplugin.RouteRequestContext); ok {
			if fields := videoBodyFields(request.Body); fields != nil {
				return fields, nil
			}
		}
	}
	value, _ := c.Get("task_request")
	if _, typed := value.(relaycommon.TaskSubmitReq); !typed {
		return nil, nil
	}
	// A legacy typed task request may discard explicit zero/invalid values.
	// Decode the scalar fields again before accepting an adaptor default.
	contentType := c.GetHeader("Content-Type")
	if strings.HasPrefix(contentType, "application/json") {
		var request struct {
			Duration any `json:"duration"`
			Seconds  any `json:"seconds"`
		}
		if err := common.UnmarshalBodyReusable(c, &request); err != nil {
			return nil, err
		}
		return map[string]any{"duration": request.Duration, "seconds": request.Seconds}, nil
	}
	if strings.HasPrefix(contentType, "multipart/form-data") {
		fields := make(map[string]any, 2)
		for _, key := range []string{"duration", "seconds"} {
			if values := c.Request.PostForm[key]; len(values) == 1 {
				fields[key] = values[0]
			} else if len(values) > 1 {
				fields[key] = values
			}
		}
		return fields, nil
	}
	return nil, nil
}

func videoBodyFields(body any) map[string]any {
	fields := videoParameterObject(body)
	switch fields["kind"] {
	case string(jsplugin.BodyJSON):
		return videoParameterObject(fields["value"])
	case string(jsplugin.BodyForm), string(jsplugin.BodyMultipart):
		form, _ := fields["fields"].(map[string][]string)
		values := make(map[string]any, len(form))
		for key, field := range form {
			if len(field) == 1 {
				values[key] = field[0]
			} else if len(field) > 1 {
				values[key] = field
			}
		}
		return values
	case string(jsplugin.BodyNone):
		return nil
	default:
		return fields
	}
}

// Collect video settings from the request/config envelopes used by adapters,
// never from a nested input image, video reference, or response metadata.
func videoParameterScopes(fields map[string]any) []map[string]any {
	if len(fields) == 0 {
		return nil
	}
	scopes := []map[string]any{fields}
	for _, name := range []string{"parameters", "config", "metadata"} {
		value := videoParameterObject(fields[name])
		if len(value) > 0 {
			scopes = append(scopes, value)
		}
	}
	if metadata := videoParameterObject(fields["metadata"]); len(metadata) > 0 {
		for _, name := range []string{"parameters", "config"} {
			if value := videoParameterObject(metadata[name]); len(value) > 0 {
				scopes = append(scopes, value)
			}
		}
	}
	return scopes
}

func videoParameterObject(value any) map[string]any {
	switch data := value.(type) {
	case map[string]any:
		return data
	case string:
		var fields map[string]any
		if common.Unmarshal([]byte(data), &fields) == nil {
			return fields
		}
	}
	return nil
}

func videoDuration(request map[string]any) (int, error) {
	var seconds int
	for _, fields := range videoParameterScopes(request) {
		if fields["auto_duration"] == true || fields["auto_duration"] == "true" {
			return 0, fmt.Errorf("an explicit video duration is required when video prices are configured")
		}
		for _, key := range []string{"seconds", "duration", "durationSeconds", "duration_seconds", "video_duration"} {
			raw := fields[key]
			if raw == nil {
				continue
			}
			value, ok := videoPositiveInteger(raw)
			if !ok || value > relaycommon.MaxTaskDurationSeconds {
				return 0, fmt.Errorf("video duration must be a positive whole number of seconds")
			}
			if seconds != 0 && seconds != value {
				return 0, fmt.Errorf("video duration fields disagree")
			}
			seconds = value
		}
	}
	return seconds, nil
}

func videoResolution(request map[string]any) (resolution string, isSize bool, err error) {
	scopes := videoParameterScopes(request)
	for _, fields := range scopes {
		for _, key := range []string{"resolution", "videoResolution", "video_resolution"} {
			if value, exists := fields[key]; exists && value != nil {
				resolution, isSize = normalizeVideoResolutionValue(value)
				if resolution == "" {
					return "", false, fmt.Errorf("video resolution must be a resolution tier or width × height")
				}
				return resolution, isSize, nil
			}
		}
	}
	for _, fields := range scopes {
		if resolution, isSize = normalizeVideoResolutionValue(fields["size"]); resolution != "" {
			return resolution, isSize, nil
		}
		width, widthOK := videoPositiveInteger(fields["width"])
		height, heightOK := videoPositiveInteger(fields["height"])
		if widthOK && heightOK {
			return billing_setting.NormalizeVideoResolution(strconv.Itoa(min(width, height))), true, nil
		}
	}
	return "", false, nil
}

func normalizeVideoResolutionValue(value any) (string, bool) {
	if text, ok := value.(string); ok {
		return billing_setting.NormalizeVideoResolution(text), strings.ContainsAny(text, "xX×*")
	}
	if size, ok := videoPositiveInteger(value); ok {
		return billing_setting.NormalizeVideoResolution(strconv.Itoa(size)), false
	}
	return "", false
}

func videoPositiveInteger(value any) (int, bool) {
	var number float64
	switch v := value.(type) {
	case float64:
		number = v
	case int:
		return v, v > 0
	case json.Number:
		number, _ = v.Float64()
	case string:
		number, _ = strconv.ParseFloat(strings.TrimSpace(v), 64)
	}
	if number <= 0 || math.IsNaN(number) || number > math.MaxInt32 || math.Trunc(number) != number {
		return 0, false
	}
	return int(number), true
}
