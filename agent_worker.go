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
	// Validate before opening a database or claiming any work. P03-T04/T05 will
	// supply the trusted model channel and durable executor. Until then nil is
	// intentional: an independently running worker waits without claiming Runs.
	if err := options.Validate(); err != nil {
		return err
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
	worker, err := runapplication.NewWorker(runrepository.NewWorkerRepository(db), nil, options)
	if err != nil {
		return err
	}
	common.SysLog("Agent worker started; execution adapter unavailable; new claims disabled")
	return worker.Run(ctx)
}
