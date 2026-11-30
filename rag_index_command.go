package main

import (
	"context"
	"errors"
	"fmt"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/repository/agentknowledge"
	"github.com/QuantumNous/new-api/service/agentknowledge/retrieval"
	"github.com/joho/godotenv"
)

func runKnowledgeIndexCommand(args []string) error {
	if len(args) != 1 {
		return errors.New("usage: new-api rag-index status|stage|verify|promote|rollback")
	}
	command := args[0]
	switch command {
	case "status", "stage", "verify", "promote", "rollback":
	default:
		return errors.New("usage: new-api rag-index status|stage|verify|promote|rollback")
	}

	_ = godotenv.Load(".env")
	if common.JingxiDemoEnabled() {
		return errors.New("JINGXI_DEMO only supports the local showcase server")
	}
	os.Args = os.Args[:1]
	common.InitEnv()
	interrupt, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	ctx, cancel := context.WithTimeout(interrupt, 20*time.Minute)
	defer cancel()
	db, err := model.OpenAgentWorkerDB(ctx)
	if err != nil {
		return err
	}
	conn, err := db.DB()
	if err != nil {
		return err
	}
	defer conn.Close()

	var state model.AgentKnowledgeGenerationState
	switch command {
	case "status":
		state, err = agentknowledge.ReadIndexGeneration(ctx, db)
	case "stage":
		state, err = agentknowledge.StageIndexGeneration(ctx, db)
	case "verify":
		state, err = agentknowledge.VerifyIndexGeneration(ctx, db)
	case "promote":
		state, err = agentknowledge.PromoteIndexGeneration(ctx, db)
	case "rollback":
		state, err = agentknowledge.RollbackIndexGeneration(ctx, db)
	}
	if err != nil {
		return err
	}
	report := map[string]any{"selection": state}
	if command == "status" {
		profiles := make(map[string]string, 3)
		for _, slot := range []struct {
			name string
			id   func() (string, error)
		}{
			{"primary", retrieval.PrimaryProfile},
			{"candidate", retrieval.CandidateProfile},
			{"previous", retrieval.PreviousProfile},
		} {
			if id, configErr := slot.id(); configErr == nil && id != "" {
				profiles[slot.name] = id
			}
		}
		report["configured_profiles"] = profiles
	}
	if state.CandidateProfile != "" {
		if progress, err := model.KnowledgeGenerationCoverage(ctx, db, state.CandidateProfile); err == nil {
			report["candidate_coverage"] = progress
		} else {
			return err
		}
	}
	output, err := common.Marshal(report)
	if err != nil {
		return err
	}
	fmt.Println(string(output))
	return nil
}
