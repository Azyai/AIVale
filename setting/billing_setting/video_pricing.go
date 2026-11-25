package billing_setting

import (
	"bytes"
	"encoding/json"
	"fmt"
	"math"
	"slices"
	"strconv"
	"strings"
	"sync/atomic"

	relaycommon "github.com/QuantumNous/new-api/relay/common"
)

const VideoPricingOption = "billing_setting.video_pricing"

type VideoPricing struct {
	MinSeconds int                `json:"min_seconds"`
	MaxSeconds int                `json:"max_seconds"`
	Tiers      []VideoPricingTier `json:"tiers"`
}

type VideoPricingTier struct {
	Resolution    string   `json:"resolution"`
	MinSeconds    int      `json:"min_seconds"`
	MaxSeconds    int      `json:"max_seconds"`
	Price         float64  `json:"price"`
	OriginalPrice *float64 `json:"original_price,omitempty"`
}

type videoPricingTierJSON struct {
	Resolution    string   `json:"resolution"`
	MinSeconds    int      `json:"min_seconds"`
	MaxSeconds    int      `json:"max_seconds"`
	Price         *float64 `json:"price"`
	OriginalPrice *float64 `json:"original_price,omitempty"`
}

var videoPricingSnapshot atomic.Pointer[map[string]VideoPricing]

func ParseVideoPricing(value any) (VideoPricing, error) {
	raw, err := json.Marshal(value)
	if err != nil {
		return VideoPricing{}, err
	}
	return parseVideoPricingJSON(raw)
}

func parseVideoPricingJSON(raw []byte) (VideoPricing, error) {
	var data struct {
		MinSeconds int                    `json:"min_seconds"`
		MaxSeconds int                    `json:"max_seconds"`
		Tiers      []videoPricingTierJSON `json:"tiers"`
	}
	decoder := json.NewDecoder(bytes.NewReader(raw))
	decoder.DisallowUnknownFields()
	if err := decoder.Decode(&data); err != nil {
		return VideoPricing{}, err
	}
	if data.MinSeconds < 1 || data.MaxSeconds > relaycommon.MaxTaskDurationSeconds || data.MinSeconds > data.MaxSeconds {
		return VideoPricing{}, fmt.Errorf("video duration must be an inclusive range between 1 and %d seconds", relaycommon.MaxTaskDurationSeconds)
	}
	if len(data.Tiers) == 0 {
		return VideoPricing{}, fmt.Errorf("at least one video pricing row is required")
	}
	profile := VideoPricing{
		MinSeconds: data.MinSeconds,
		MaxSeconds: data.MaxSeconds,
		Tiers:      make([]VideoPricingTier, 0, len(data.Tiers)),
	}
	for index, row := range data.Tiers {
		resolution := NormalizeVideoResolution(row.Resolution)
		if resolution == "" {
			return VideoPricing{}, fmt.Errorf("video pricing row %d has an invalid resolution", index+1)
		}
		if row.MinSeconds < data.MinSeconds || row.MaxSeconds > data.MaxSeconds || row.MinSeconds > row.MaxSeconds {
			return VideoPricing{}, fmt.Errorf("video pricing row %d must be inside the configured duration range", index+1)
		}
		if row.Price == nil || !validVideoPrice(*row.Price) {
			return VideoPricing{}, fmt.Errorf("video pricing row %d requires a finite, non-negative current price", index+1)
		}
		if row.OriginalPrice != nil && (!validVideoPrice(*row.OriginalPrice) || *row.OriginalPrice < *row.Price) {
			return VideoPricing{}, fmt.Errorf("video pricing row %d requires an original price at least as high as the current price", index+1)
		}
		profile.Tiers = append(profile.Tiers, VideoPricingTier{
			Resolution: resolution, MinSeconds: row.MinSeconds, MaxSeconds: row.MaxSeconds,
			Price: *row.Price, OriginalPrice: row.OriginalPrice,
		})
	}
	sorted := slices.Clone(profile.Tiers)
	slices.SortFunc(sorted, func(a, b VideoPricingTier) int {
		if a.Resolution != b.Resolution {
			return strings.Compare(a.Resolution, b.Resolution)
		}
		return a.MinSeconds - b.MinSeconds
	})
	for index := 1; index < len(sorted); index++ {
		current, previous := sorted[index], sorted[index-1]
		if current.Resolution == previous.Resolution && current.MinSeconds <= previous.MaxSeconds {
			return VideoPricing{}, fmt.Errorf("video pricing ranges for %s must not overlap", current.Resolution)
		}
	}
	return profile, nil
}

func validVideoPrice(price float64) bool {
	return price >= 0 && !math.IsInf(price, 0)
}

func NormalizeVideoResolution(value string) string {
	value = strings.TrimSpace(strings.NewReplacer("×", "x", "*", "x").Replace(strings.ToLower(value)))
	switch value {
	case "2k", "4k", "8k":
		return value
	}
	vertical, err := strconv.Atoi(strings.TrimSuffix(value, "p"))
	if width, height, isSize := strings.Cut(value, "x"); isSize {
		w, widthErr := strconv.Atoi(strings.TrimSpace(width))
		h, heightErr := strconv.Atoi(strings.TrimSpace(height))
		if widthErr != nil || heightErr != nil {
			return ""
		}
		vertical, err = min(w, h), nil
	}
	if err != nil || vertical <= 0 {
		return ""
	}
	switch vertical {
	case 2160:
		return "4k"
	case 4320:
		return "8k"
	default:
		return strconv.Itoa(vertical) + "p"
	}
}

// UpdateVideoPricingOption publishes a validated, immutable configuration map.
func UpdateVideoPricingOption(value string) error {
	var entries map[string]json.RawMessage
	if err := json.Unmarshal([]byte(value), &entries); err != nil {
		return err
	}
	if entries == nil {
		return fmt.Errorf("video pricing must be a model-to-profile object")
	}
	profiles := make(map[string]VideoPricing, len(entries))
	for name, row := range entries {
		profile, err := parseVideoPricingJSON(row)
		if err != nil {
			return fmt.Errorf("model %s: %w", name, err)
		}
		profiles[name] = profile
	}
	videoPricingSnapshot.Store(&profiles)
	return nil
}

func HasVideoPricing(name string) bool {
	data := videoPricingSnapshot.Load()
	if data == nil {
		return false
	}
	_, exists := (*data)[name]
	return exists
}

func GetVideoPricing(name string) (VideoPricing, bool) {
	data := videoPricingSnapshot.Load()
	if data == nil {
		return VideoPricing{}, false
	}
	profile, exists := (*data)[name]
	profile.Tiers = slices.Clone(profile.Tiers)
	for index, row := range profile.Tiers {
		if row.OriginalPrice != nil {
			original := *row.OriginalPrice
			profile.Tiers[index].OriginalPrice = &original
		}
	}
	return profile, exists
}
