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
		uri, parseErr := agentWorkerSQLiteURI(common.SQLitePath)
		if parseErr != nil {
			return nil, parseErr
		}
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

func agentWorkerSQLiteURI(dsn string) (string, error) {
	path, rawQuery, _ := strings.Cut(dsn, "?")
	if strings.HasPrefix(dsn, "file:") {
		uri, err := url.Parse(dsn)
		if err != nil || (uri.Host != "" && !strings.EqualFold(uri.Host, "localhost")) || uri.User != nil || uri.Fragment != "" {
			return "", ErrAgentWorkerDatabase
		}
		path, rawQuery = uri.Path, uri.RawQuery
		if uri.Opaque != "" {
			path, err = url.PathUnescape(uri.Opaque)
			if err != nil {
				return "", ErrAgentWorkerDatabase
			}
		}
		// file:///C:/... has a URI path rooted at the Windows drive.
		if strings.HasPrefix(path, "/") && filepath.VolumeName(filepath.FromSlash(path[1:])) != "" {
			path = path[1:]
		}
	}
	options, err := url.ParseQuery(rawQuery)
	if err != nil || path == "" || path == ":memory:" {
		return "", ErrAgentWorkerDatabase
	}
	for _, mode := range options["mode"] {
		if mode != "rw" && mode != "rwc" {
			return "", ErrAgentWorkerDatabase
		}
	}
	path, err = filepath.Abs(filepath.FromSlash(path))
	if err != nil {
		return "", ErrAgentWorkerDatabase
	}
	if info, err := os.Stat(path); err != nil || !info.Mode().IsRegular() {
		return "", ErrAgentWorkerDatabase
	}
	// Keep the API's SQLite connection options. mode=rw also closes the
	// stat/open race without letting a worker create a new database.
	options.Set("mode", "rw")
	return (&url.URL{Scheme: "file", Path: "/" + strings.TrimPrefix(filepath.ToSlash(path), "/"), RawQuery: options.Encode()}).String(), nil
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
