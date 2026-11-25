package operation_setting

import (
	"crypto/aes"
	"crypto/cipher"
	"encoding/base64"
	"errors"
	"io"
	"os"
	"strings"
)

const (
	paymentCredentialPrefix = "enc:v1:"
	MaxPaymentKeyBytes      = 8192
)

var ErrPaymentCredentialKeyUnavailable = errors.New("payment credential encryption key is missing or invalid")
var ErrPaymentCredentialUnreadable = errors.New("saved payment credential cannot be decrypted")

// PaymentCredentialCipher holds the deployment-specific payment encryption key.
// The key is provided separately from the application database.
type PaymentCredentialCipher struct {
	aead cipher.AEAD
}

func LoadPaymentCredentialCipher() (*PaymentCredentialCipher, error) {
	encoded := strings.TrimSpace(os.Getenv("PAYMENT_CREDENTIAL_ENCRYPTION_KEY"))
	path := strings.TrimSpace(os.Getenv("PAYMENT_CREDENTIAL_ENCRYPTION_KEY_FILE"))
	if path != "" {
		if encoded != "" {
			return nil, ErrPaymentCredentialKeyUnavailable
		}
		file, err := os.Open(path)
		if err != nil {
			return nil, ErrPaymentCredentialKeyUnavailable
		}
		defer file.Close()
		info, err := file.Stat()
		if err != nil || !info.Mode().IsRegular() || info.Size() > 128 {
			return nil, ErrPaymentCredentialKeyUnavailable
		}
		data, err := io.ReadAll(io.LimitReader(file, 129))
		defer clear(data)
		if err != nil || len(data) > 128 {
			return nil, ErrPaymentCredentialKeyUnavailable
		}
		encoded = strings.TrimSpace(string(data))
	}
	key, err := base64.StdEncoding.Strict().DecodeString(encoded)
	defer clear(key)
	if err != nil || len(key) != 32 {
		return nil, ErrPaymentCredentialKeyUnavailable
	}
	block, err := aes.NewCipher(key)
	if err != nil {
		return nil, ErrPaymentCredentialKeyUnavailable
	}
	aead, err := cipher.NewGCMWithRandomNonce(block)
	if err != nil {
		return nil, ErrPaymentCredentialKeyUnavailable
	}
	return &PaymentCredentialCipher{aead: aead}, nil
}

func IsEncryptedPaymentCredential(value string) bool {
	return strings.HasPrefix(value, "enc:")
}

func (crypto *PaymentCredentialCipher) Seal(field, value string) (string, error) {
	if value == "" {
		return "", nil
	}
	if crypto == nil {
		return "", ErrPaymentCredentialKeyUnavailable
	}
	if len(value) > MaxPaymentKeyBytes || IsEncryptedPaymentCredential(value) {
		return "", errors.New("invalid payment credential")
	}
	sealed := crypto.aead.Seal(nil, nil, []byte(value), []byte("aivale/payment-credential/v1/"+field))
	return paymentCredentialPrefix + base64.RawStdEncoding.EncodeToString(sealed), nil
}

func (crypto *PaymentCredentialCipher) Open(field, value string) (string, error) {
	if value == "" {
		return "", nil
	}
	if crypto == nil {
		return "", ErrPaymentCredentialKeyUnavailable
	}
	encoded, valid := strings.CutPrefix(value, paymentCredentialPrefix)
	if !valid || len(encoded) > base64.RawStdEncoding.EncodedLen(MaxPaymentKeyBytes+crypto.aead.Overhead()) {
		return "", ErrPaymentCredentialUnreadable
	}
	sealed, err := base64.RawStdEncoding.Strict().DecodeString(encoded)
	if err != nil || len(sealed) <= crypto.aead.Overhead() {
		return "", ErrPaymentCredentialUnreadable
	}
	plaintext, err := crypto.aead.Open(nil, nil, sealed, []byte("aivale/payment-credential/v1/"+field))
	defer clear(plaintext)
	if err != nil {
		return "", ErrPaymentCredentialUnreadable
	}
	return string(plaintext), nil
}
