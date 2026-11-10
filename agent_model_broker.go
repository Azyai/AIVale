package main

import (
	"context"
	"crypto/tls"
	"crypto/x509"
	"errors"
	"io"
	"log"
	"net"
	"net/http"
	"os"
	"strconv"
	"time"

	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/relay/helper"
	agentrunrepo "github.com/QuantumNous/new-api/repository/agentrun"
	"github.com/QuantumNous/new-api/service/agentrun/application"
	"github.com/QuantumNous/new-api/service/agentrun/gateway"
	"github.com/QuantumNous/new-api/setting/agent_setting"
	agenttypes "github.com/QuantumNous/new-api/types/agent"
)

// The public API router never mounts broker routes. Explicit TLS deployment
// configuration is required even on loopback; proxy identity headers do not
// participate in client authentication.
func startAgentModelBroker() (*http.Server, <-chan error, error) {
	address := os.Getenv("AGENT_BROKER_LISTEN")
	if address == "" {
		return nil, nil, nil
	}
	invalid := errors.New("invalid agent broker configuration")
	host, port, err := net.SplitHostPort(address)
	if err != nil {
		return nil, nil, invalid
	}
	ip := net.ParseIP(host)
	parsedPort, err := strconv.Atoi(port)
	if ip == nil || !ip.IsLoopback() || err != nil || parsedPort < 1 || parsedPort > 65535 {
		return nil, nil, invalid
	}
	certificate, err := tls.LoadX509KeyPair(os.Getenv("AGENT_BROKER_TLS_CERT_FILE"), os.Getenv("AGENT_BROKER_TLS_KEY_FILE"))
	if err != nil {
		return nil, nil, invalid
	}
	caPEM, err := os.ReadFile(os.Getenv("AGENT_BROKER_CLIENT_CA_FILE"))
	if err != nil || len(caPEM) > 1024*1024 {
		return nil, nil, invalid
	}
	clients := x509.NewCertPool()
	if !clients.AppendCertsFromPEM(caPEM) {
		return nil, nil, invalid
	}
	secret, err := os.ReadFile(os.Getenv("AGENT_BROKER_HMAC_KEY_FILE"))
	if err != nil || len(secret) < 32 || len(secret) > 64 {
		return nil, nil, invalid
	}
	repo := agentrunrepo.NewBrokerRepository(model.DB)
	broker, err := application.NewModelBroker(repo, repo, gateway.Adapter{}, secret, agentModelBrokerReady, func(output uint64) bool {
		if output == 0 || output > uint64(^uint(0)) {
			return false
		}
		bounded := uint(output)
		return !helper.ExceedsMaxTokensLimit(&bounded)
	})
	if err != nil {
		return nil, nil, invalid
	}
	handler, err := gateway.NewHTTPHandler(broker, os.Getenv("AGENT_BROKER_WORKER_URI"))
	if err != nil {
		return nil, nil, invalid
	}
	server := &http.Server{Addr: address, Handler: handler, ReadHeaderTimeout: 5 * time.Second, ReadTimeout: 5 * time.Second, WriteTimeout: 35 * time.Second, IdleTimeout: 5 * time.Second, MaxHeaderBytes: 16 * 1024,
		ErrorLog: log.New(io.Discard, "", 0), TLSConfig: &tls.Config{MinVersion: tls.VersionTLS13, Certificates: []tls.Certificate{certificate}, ClientCAs: clients, ClientAuth: tls.RequireAndVerifyClientCert}}
	listener, err := tls.Listen("tcp", address, server.TLSConfig)
	if err != nil {
		return nil, nil, errors.New("agent broker listener unavailable")
	}
	failures := make(chan error, 1)
	go func() {
		if err := server.Serve(listener); err != nil && !errors.Is(err, http.ErrServerClosed) {
			failures <- errors.New("agent broker listener stopped")
		}
	}()
	return server, failures, nil
}

func agentModelBrokerReady(ctx context.Context) error {
	if err := model.ReloadAgentWorkerOptions(ctx, model.DB); err != nil || !agent_setting.CanClaimNewWork() {
		return agenttypes.NewError(agenttypes.RuntimeUnavailable, nil)
	}
	return nil
}
