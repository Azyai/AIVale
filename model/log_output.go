package model

import (
	"errors"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/QuantumNous/new-api/common"
	"gorm.io/gorm"
)

// Older rows have only a JSON array. Count distinct known strings so order
// and repeated labels cannot change the class. No database JSON extension is
// required. New rows skip this fallback via the first CASE branch.
var logModalitySQL = func() string {
	var present, single []string
	for _, value := range []string{"text", "image", "audio", "video", "file"} {
		match := `logs.output_modalities LIKE '%"` + value + `"%'`
		present = append(present, "CASE WHEN "+match+" THEN 1 ELSE 0 END")
		single = append(single, "WHEN "+match+" THEN '"+value+"'")
	}
	return "(CASE WHEN logs.modality <> '' THEN logs.modality WHEN (" + strings.Join(present, " + ") +
		") > 1 THEN 'multimodal' " + strings.Join(single, " ") + " ELSE 'text' END)"
}()

// Keep the lookup independent of enabled channels. Late task settlements can
// still use a declared model after its route has been disabled.
var logOutputCache struct {
	sync.Mutex
	db      *gorm.DB
	expires time.Time
	index   modelMetadataIndex
}

func invalidateLogOutputCache() {
	logOutputCache.Lock()
	defer logOutputCache.Unlock()
	logOutputCache.expires = time.Time{}
}

func logOutputIndex() modelMetadataIndex {
	logOutputCache.Lock()
	defer logOutputCache.Unlock()
	if DB != logOutputCache.db {
		logOutputCache.db = DB
		logOutputCache.index = modelMetadataIndex{}
		logOutputCache.expires = time.Time{}
	}
	if DB == nil || time.Now().Before(logOutputCache.expires) {
		return logOutputCache.index
	}
	var records []Model
	if err := DB.Select("model_name", "name_rule", "modality", "input_modalities", "output_modalities").Order("id").Find(&records).Error; err != nil {
		// Keep logging with the last known declarations during a metadata outage.
		common.SysError("failed to load model outputs for logs: " + err.Error())
		logOutputCache.expires = time.Now().Add(time.Second)
		return logOutputCache.index
	}
	for i := range records {
		if err := records[i].normalizeModalities(); err != nil {
			records[i].InputModalities, records[i].OutputModalities = nil, nil
		}
	}
	logOutputCache.index = indexModelMetadata(records)
	logOutputCache.expires = time.Now().Add(time.Minute)
	return logOutputCache.index
}

func modelLogModalities(name string) (string, []string) {
	metadata := logOutputIndex().match(name)
	if metadata == nil {
		return "text", []string{"text"}
	}
	modality := metadata.EffectiveModality()
	if len(metadata.OutputModalities) > 0 {
		return modality, slices.Clone(metadata.OutputModalities)
	}
	if validModelModality(modality) {
		return modality, []string{modality}
	}
	return modality, []string{"text"}
}

func (log *Log) hasModelOutput() bool {
	return strings.TrimSpace(log.ModelName) != "" && (log.Type == LogTypeConsume || log.Type == LogTypeRefund || log.Type == LogTypeError)
}

// Older rows have no snapshot. Never reclassify them from today's catalog.
func (log *Log) AfterFind(_ *gorm.DB) error {
	if !log.hasModelOutput() {
		return nil
	}
	if len(log.OutputModalities) == 0 {
		log.OutputModalities = []string{"text"}
	}
	if log.Modality == "" {
		legacy := Model{OutputModalities: slices.Clone(log.OutputModalities)}
		if err := legacy.normalizeModalities(); err != nil {
			return err
		}
		log.Modality = legacy.EffectiveModality()
	}
	return nil
}

func applyLogOutputFilter(tx *gorm.DB, filter []string) (*gorm.DB, error) {
	// The first argument is the legacy output filter. A unified modality
	// matches one classification, never an individual output of a mixed model.
	if len(filter) > 1 && filter[1] != "" {
		if !ValidUnifiedModality(filter[1]) {
			return nil, errors.New("invalid model modality")
		}
		tx = tx.Where("logs.model_name <> '' AND logs.type IN ?", []int{LogTypeConsume, LogTypeRefund, LogTypeError}).
			Where(logModalitySQL+" = ?", filter[1])
	}
	if len(filter) == 0 || filter[0] == "" {
		return tx, nil
	}
	value := strings.ToLower(strings.TrimSpace(filter[0]))
	if !validModelModality(value) {
		return nil, errors.New("invalid output modality")
	}
	// Match a complete, allowlisted JSON string in a bounded array. This
	// works on all log databases without expanding a charge into multiple rows.
	tx = tx.Where("logs.model_name <> '' AND logs.type IN ?", []int{LogTypeConsume, LogTypeRefund, LogTypeError})
	pattern := `%"` + value + `"%`
	if value == "text" {
		return tx.Where("(logs.output_modalities IS NULL OR logs.output_modalities IN ('', '[]', 'null') OR logs.output_modalities LIKE ?)", pattern), nil
	}
	return tx.Where("logs.output_modalities LIKE ?", pattern), nil
}
