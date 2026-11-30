package main

import (
	"errors"
	"net"
	"os"
	"strconv"

	"github.com/QuantumNous/new-api/common"
	mysqldriver "github.com/go-sql-driver/mysql"
)

func validateJingxiDemoEnvironment() (string, error) {
	config, err := mysqldriver.ParseDSN(os.Getenv("SQL_DSN"))
	if err != nil || config.Net != "tcp" || config.Addr != "127.0.0.1:3317" || config.DBName != "jingxi_demo" || config.User != "jingxi_demo" {
		return "", errors.New("JINGXI_DEMO requires the dedicated jingxi_demo MySQL connection at 127.0.0.1:3317")
	}
	if os.Getenv("LOG_SQL_DSN") != "" || os.Getenv("REDIS_CONN_STRING") != "" || !common.IsMasterNode {
		return "", errors.New("JINGXI_DEMO requires a local master with shared database logging and no Redis")
	}
	listenHost := os.Getenv("HTTP_LISTEN_HOST")
	if !net.ParseIP(listenHost).IsLoopback() {
		return "", errors.New("JINGXI_DEMO requires a loopback HTTP_LISTEN_HOST")
	}
	port := os.Getenv("PORT")
	if port == "" {
		port = strconv.Itoa(*common.Port)
	}
	return "http://" + net.JoinHostPort(listenHost, port), nil
}
