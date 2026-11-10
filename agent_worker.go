package main

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"errors"
	"os"
	"os/signal"
	"strconv"
	"syscall"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/logger"
	"github.com/QuantumNous/new-api/model"
	runrepository "github.com/QuantumNous/new-api/repository/agentrun"
	runapplication "github.com/QuantumNous/new-api/service/agentrun/application"
	"github.com/QuantumNous/new-api/setting/agent_setting"
	"github.com/joho/godotenv"
)

func runAgentWorker() error {
	_ = godotenv.Load(".env")
	common.InitEnv()
	logger.SetupLogger()
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	return serveAgentWorker(ctx)
}

func serveAgentWorker(ctx context.Context) error {
	owner := os.Getenv("AGENT_WORKER_ID")
	if owner == "" {
		var identity [16]byte
		if _, err := rand.Read(identity[:]); err != nil {
			return errors.New("cannot create agent worker identity")
		}
		owner = "worker-" + hex.EncodeToString(identity[:])
	}
	options := runapplication.WorkerOptions{
		Owner: owner, LeaseDuration: 30 * time.Second, PollInterval: time.Second,
		DrainTimeout: 30 * time.Second, CanClaim: agent_setting.CanClaimNewWork,
	}
	for _, setting := range []struct {
		name   string
		target *time.Duration
	}{
		{"AGENT_WORKER_LEASE_MS", &options.LeaseDuration},
		{"AGENT_WORKER_POLL_MS", &options.PollInterval},
		{"AGENT_WORKER_DRAIN_MS", &options.DrainTimeout},
	} {
		if value, ok := os.LookupEnv(setting.name); ok {
			milliseconds, err := strconv.ParseInt(value, 10, 64)
			if err != nil || milliseconds < 1 || milliseconds > 600000 {
				return errors.New("invalid agent worker duration configuration")
			}
			*setting.target = time.Duration(milliseconds) * time.Millisecond
		}
	}
	// Validate configuration and deployment identity before opening a database
	// or claiming work. Without a protected model transport, remain in standby.
	if err := options.Validate(); err != nil {
		return err
	}
	client, err := configuredAgentTextModelClient(owner)
	if err != nil {
		return err
	}
	if client != nil {
		defer client.Close()
	}
	db, err := model.OpenAgentWorkerDB(ctx)
	if err != nil {
		return err
	}
	sqlDB, err := db.DB()
	if err != nil {
		return err
	}
	defer func() { _ = sqlDB.Close() }()
	options.Refresh = func(refresh context.Context) error {
		return model.ReloadAgentWorkerOptions(refresh, db)
	}
	var executor runapplication.WorkerExecutor
	if client != nil {
		executor, err = runapplication.NewSingleTextRunner(runrepository.NewExecutionRepository(db), client)
		if err != nil {
			return err
		}
	}
	worker, err := runapplication.NewWorker(runrepository.NewWorkerRepository(db), executor, options)
	if err != nil {
		return err
	}
	if executor == nil {
		common.SysLog("Agent worker started; execution adapter unavailable; new claims disabled")
	} else {
		common.SysLog("Agent worker started; single text execution adapter ready")
	}
	return worker.Run(ctx)
}
