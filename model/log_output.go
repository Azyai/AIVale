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
	if err := DB.Select("model_name", "name_rule", "output_modalities").Order("id").Find(&records).Error; err != nil {
		// Keep logging with the last known declarations during a metadata outage.
		common.SysError("failed to load model outputs for logs: " + err.Error())
		logOutputCache.expires = time.Now().Add(time.Second)
		return logOutputCache.index
	}
	for i := range records {
		if err := records[i].normalizeModalities(); err != nil {
			records[i].OutputModalities = nil
		}
	}
	logOutputCache.index = indexModelMetadata(records)
	logOutputCache.expires = time.Now().Add(time.Minute)
	return logOutputCache.index
}

func modelLogOutputs(name string) []string {
	if metadata := logOutputIndex().match(name); metadata != nil && len(metadata.OutputModalities) > 0 {
		return slices.Clone(metadata.OutputModalities)
	}
	return []string{"text"}
}

func (log *Log) hasModelOutput() bool {
	return strings.TrimSpace(log.ModelName) != "" && (log.Type == LogTypeConsume || log.Type == LogTypeRefund || log.Type == LogTypeError)
}

// Older rows have no snapshot. Never reclassify them from today's catalog.
func (log *Log) AfterFind(_ *gorm.DB) error {
	if log.hasModelOutput() && len(log.OutputModalities) == 0 {
		log.OutputModalities = []string{"text"}
	}
	return nil
}

func applyLogOutputFilter(tx *gorm.DB, filter []string) (*gorm.DB, error) {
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
