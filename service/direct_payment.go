package service

import (
	"crypto"
	"crypto/rsa"
	"crypto/sha256"
	"encoding/base64"
	"errors"
	"io"
	"net/http"
	"strconv"
	"strings"
	"time"
)

const directPaymentBodyLimit = 64 << 10

var directPaymentHTTPClient = &http.Client{
	Timeout: 8 * time.Second,
	CheckRedirect: func(_ *http.Request, _ []*http.Request) error {
		return http.ErrUseLastResponse
	},
}

var errInvalidDirectPayment = errors.New("invalid payment response")

type DirectPaymentTransaction struct {
	TradeNo         string
	ProviderTradeNo string
	AppID           string
	MerchantID      string
	AmountCents     int64
	Status          string
}

func directPaymentResponse(req *http.Request) ([]byte, *http.Response, error) {
	resp, err := directPaymentHTTPClient.Do(req)
	if err != nil {
		return nil, nil, errors.New("payment provider unavailable")
	}
	defer resp.Body.Close()
	body, err := io.ReadAll(io.LimitReader(resp.Body, directPaymentBodyLimit+1))
	if err != nil || len(body) > directPaymentBodyLimit {
		return nil, nil, errInvalidDirectPayment
	}
	return body, resp, nil
}

func directPaymentSign(key *rsa.PrivateKey, content []byte) (string, error) {
	digest := sha256.Sum256(content)
	signature, err := rsa.SignPKCS1v15(nil, key, crypto.SHA256, digest[:])
	return base64.StdEncoding.EncodeToString(signature), err
}

func directPaymentVerify(key *rsa.PublicKey, content []byte, encodedSignature string) error {
	signature, err := base64.StdEncoding.DecodeString(encodedSignature)
	if err != nil || len(signature) != key.Size() {
		return errInvalidDirectPayment
	}
	digest := sha256.Sum256(content)
	if err := rsa.VerifyPKCS1v15(key, crypto.SHA256, digest[:], signature); err != nil {
		return errInvalidDirectPayment
	}
	return nil
}

// parseCNYAmount admits only decimal yuan with at most two fractional digits.
// Keeping the signed value as cents avoids reconciliation via floating point.
func parseCNYAmount(amount string) (int64, error) {
	whole, fractional, hasFraction := strings.Cut(amount, ".")
	if len(whole) == 0 || len(whole) > 12 || hasFraction && (len(fractional) == 0 || len(fractional) > 2) {
		return 0, errInvalidDirectPayment
	}
	for _, char := range whole + fractional {
		if char < '0' || char > '9' {
			return 0, errInvalidDirectPayment
		}
	}
	amountCents, err := strconv.ParseInt(whole+fractional+strings.Repeat("0", 2-len(fractional)), 10, 64)
	if err != nil || amountCents <= 0 {
		return 0, errInvalidDirectPayment
	}
	return amountCents, nil
}
