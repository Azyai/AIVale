package main

import (
	"crypto/tls"
	"crypto/x509"
	"errors"
	"io"
	"os"

	"github.com/QuantumNous/new-api/service/agentrun/modelclient"
)

// configuredAgentTextModelClient validates explicit process credentials before
// opening the worker database. An unconfigured worker remains in standby.
func configuredAgentTextModelClient(owner string) (*modelclient.Client, error) {
	names := [...]string{
		"AGENT_WORKER_BROKER_URL", "AGENT_WORKER_BROKER_CA_FILE",
		"AGENT_WORKER_TLS_CERT_FILE", "AGENT_WORKER_TLS_KEY_FILE", "AGENT_WORKER_URI",
	}
	var values [len(names)]string
	configured := false
	for index, name := range names {
		value, present := os.LookupEnv(name)
		configured = configured || present
		values[index] = value
	}
	if !configured {
		return nil, nil
	}
	invalid := errors.New("invalid agent worker model transport configuration")
	if os.Getenv("AGENT_WORKER_ID") == "" {
		return nil, invalid
	}
	for _, value := range values {
		if value == "" {
			return nil, invalid
		}
	}
	certificate, err := tls.LoadX509KeyPair(values[2], values[3])
	if err != nil {
		return nil, invalid
	}
	file, err := os.Open(values[1])
	if err != nil {
		return nil, invalid
	}
	defer file.Close()
	info, err := file.Stat()
	if err != nil || !info.Mode().IsRegular() || info.Size() < 1 || info.Size() > 1024*1024 {
		return nil, invalid
	}
	encoded, err := io.ReadAll(io.LimitReader(file, 1024*1024+1))
	if err != nil || len(encoded) > 1024*1024 {
		return nil, invalid
	}
	roots := x509.NewCertPool()
	if !roots.AppendCertsFromPEM(encoded) {
		return nil, invalid
	}
	client, err := modelclient.New(values[0], owner, values[4], &tls.Config{
		MinVersion: tls.VersionTLS13, RootCAs: roots, Certificates: []tls.Certificate{certificate},
	})
	if err != nil {
		return nil, invalid
	}
	return client, nil
}
