package model

import (
	"context"
	"errors"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/setting/agent_setting"
	"github.com/glebarez/sqlite"
	"gorm.io/gorm"
	"gorm.io/gorm/logger"
)

var ErrAgentWorkerDatabase = errors.New("agent worker requires an existing, migrated database")

// OpenAgentWorkerDB opens the primary database only. The API/migration role owns
// schema upgrades; a worker never initializes accounts, log storage or options.
func OpenAgentWorkerDB(ctx context.Context) (*gorm.DB, error) {
	if ctx == nil {
		return nil, ErrAgentWorkerDatabase
	}
	var db *gorm.DB
	var err error
	dialect := common.DatabaseTypeSQLite
	dsn := os.Getenv("SQL_DSN")
	if dsn == "" || strings.HasPrefix(dsn, "local") {
		info, err := os.Stat(common.SQLitePath)
		if err != nil || !info.Mode().IsRegular() {
			return nil, ErrAgentWorkerDatabase
		}
		path, err := filepath.Abs(common.SQLitePath)
		if err != nil {
			return nil, ErrAgentWorkerDatabase
		}
		// mode=rw also closes the stat/open race: deletion must never turn a
		// worker startup into creation of a new SQLite database.
		uri := (&url.URL{Scheme: "file", Path: "/" + strings.TrimPrefix(filepath.ToSlash(path), "/"), RawQuery: "mode=rw"}).String()
		db, err = gorm.Open(sqlite.Open(uri), newGormConfig(true))
	} else {
		db, dialect, err = chooseDB("SQL_DSN", false)
	}
	if err != nil {
		return nil, ErrAgentWorkerDatabase
	}
	sqlDB, err := db.DB()
	if err != nil {
		return nil, ErrAgentWorkerDatabase
	}
	valid := false
	defer func() {
		if !valid {
			_ = sqlDB.Close()
		}
	}()
	sqlDB.SetMaxIdleConns(2)
	sqlDB.SetMaxOpenConns(4)
	sqlDB.SetConnMaxLifetime(time.Minute)
	if err := sqlDB.PingContext(ctx); err != nil {
		return nil, ErrAgentWorkerDatabase
	}
	common.SetMainDatabaseType(dialect)
	initCol()
	db = db.Session(&gorm.Session{Logger: logger.Discard})
	for _, table := range []any{&Option{}, &AgentWorkspace{}, &AgentRun{}, &AgentRunStep{}, &AgentRunEvent{}, &AgentOutbox{}, &AgentBudgetReservation{}, &AgentGatewayCall{}, &AgentUsageItem{}, &AgentKnowledgeBase{}, &AgentKnowledgeDocument{}, &AgentKnowledgeChunk{}} {
		columns, err := db.WithContext(ctx).Migrator().ColumnTypes(table)
		if err != nil {
			return nil, ErrAgentWorkerDatabase
		}
		statement := &gorm.Statement{DB: db}
		if err := statement.Parse(table); err != nil {
			return nil, ErrAgentWorkerDatabase
		}
		present := make(map[string]bool, len(columns))
		for _, column := range columns {
			present[column.Name()] = true
		}
		for _, field := range statement.Schema.DBNames {
			if !present[field] {
				return nil, ErrAgentWorkerDatabase
			}
		}
	}
	valid = true
	return db, nil
}

// ReloadAgentWorkerOptions reads only effective Agent switches, without running
// the API's option side effects or persisting default configuration.
func ReloadAgentWorkerOptions(ctx context.Context, db *gorm.DB) error {
	if ctx == nil || db == nil {
		return ErrAgentWorkerDatabase
	}
	values := agent_setting.DefaultOptions()
	keys := make([]string, 0, len(values))
	for key := range values {
		keys = append(keys, key)
	}
	var options []Option
	if err := db.WithContext(ctx).Select("key", "value").Where(commonKeyCol+" IN ?", keys).Find(&options).Error; err != nil {
		return ErrAgentWorkerDatabase
	}
	for _, option := range options {
		if err := agent_setting.ValidateOption(option.Key, option.Value); err != nil {
			return ErrAgentWorkerDatabase
		}
		values[option.Key] = option.Value
	}
	common.OptionMapRWMutex.Lock()
	defer common.OptionMapRWMutex.Unlock()
	if common.OptionMap == nil {
		common.OptionMap = make(map[string]string)
	}
	for key, value := range values {
		common.OptionMap[key] = value
	}
	return nil
}
