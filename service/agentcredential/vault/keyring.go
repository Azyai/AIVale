// Package vault owns credential key material and authenticated encryption.
package vault

import (
	"crypto/aes"
	"crypto/cipher"
	"crypto/hkdf"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"errors"
	"io"
	"os"
	"strings"
	"sync/atomic"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/service/agentcredential/application"
)

var ErrUnavailable = errors.New("credential key material is unavailable or invalid")

type keyMaterial struct {
	encryption cipher.AEAD
	digest     [32]byte
}

// Keyring is immutable after loading. Fields and key material are never encoded.
type Keyring struct {
	active string
	keys   map[string]keyMaterial
}

func (Keyring) String() string   { return "[credential keyring]" }
func (Keyring) GoString() string { return "[credential keyring]" }

var current atomic.Pointer[Keyring]

func Current() *Keyring { return current.Load() }

// Initialize is called by the API bootstrap, after effective options load.
// An enabled MCP deployment must supply keys; the ordinary gateway can start
// without them and credential secret writes/use then fail closed.
func Initialize(required bool) error {
	path := os.Getenv("AGENT_CREDENTIAL_KEYRING_FILE")
	if path == "" {
		current.Store(nil)
		if required {
			return ErrUnavailable
		}
		return nil
	}
	keyring, err := LoadFile(path)
	if err != nil {
		return ErrUnavailable
	}
	current.Store(keyring)
	return nil
}

func LoadFile(path string) (*Keyring, error) {
	file, err := os.Open(path)
	if err != nil {
		return nil, ErrUnavailable
	}
	defer file.Close()
	info, err := file.Stat()
	if err != nil || !info.Mode().IsRegular() || info.Size() > 64*1024 {
		return nil, ErrUnavailable
	}
	data, err := io.ReadAll(io.LimitReader(file, 64*1024+1))
	defer clear(data)
	if err != nil || len(data) > 64*1024 {
		return nil, ErrUnavailable
	}
	fields, err := common.UnmarshalJSONObjectStrict(data)
	if err != nil || len(fields) != 2 || fields["active_key_id"] == nil || fields["keys"] == nil {
		return nil, ErrUnavailable
	}
	keyring := &Keyring{keys: map[string]keyMaterial{}}
	if common.Unmarshal(fields["active_key_id"], &keyring.active) != nil || !keyIDValid(keyring.active) {
		return nil, ErrUnavailable
	}
	keys, err := common.UnmarshalJSONObjectStrict(fields["keys"])
	if err != nil || len(keys) < 1 || len(keys) > 16 {
		return nil, ErrUnavailable
	}
	for id, raw := range keys {
		var encoded string
		if !keyIDValid(id) || common.Unmarshal(raw, &encoded) != nil {
			return nil, ErrUnavailable
		}
		master, err := base64.StdEncoding.Strict().DecodeString(encoded)
		if err != nil || len(master) != 32 {
			clear(master)
			return nil, ErrUnavailable
		}
		encryptionKey, err := hkdf.Key(sha256.New, master, nil, "aivale/agent-credential/encryption/v1", 32)
		if err != nil {
			clear(master)
			return nil, ErrUnavailable
		}
		digestKey, err := hkdf.Key(sha256.New, master, nil, "aivale/agent-credential/idempotency/v1", 32)
		clear(master)
		if err != nil {
			clear(encryptionKey)
			return nil, ErrUnavailable
		}
		block, err := aes.NewCipher(encryptionKey)
		clear(encryptionKey)
		if err != nil {
			clear(digestKey)
			return nil, ErrUnavailable
		}
		aead, err := cipher.NewGCMWithRandomNonce(block)
		if err != nil {
			clear(digestKey)
			return nil, ErrUnavailable
		}
		material := keyMaterial{encryption: aead}
		copy(material.digest[:], digestKey)
		clear(digestKey)
		keyring.keys[id] = material
	}
	if _, found := keyring.keys[keyring.active]; !found {
		return nil, ErrUnavailable
	}
	return keyring, nil
}

func keyIDValid(value string) bool {
	if len(value) < 1 || len(value) > 64 {
		return false
	}
	for _, c := range []byte(value) {
		if !(c >= 'a' && c <= 'z' || c >= 'A' && c <= 'Z' || c >= '0' && c <= '9' || c == '-' || c == '_' || c == '.') {
			return false
		}
	}
	return true
}

func (keyring *Keyring) ActiveKeyID() string {
	if keyring == nil {
		return ""
	}
	return keyring.active
}

func credentialAAD(binding application.SecretBinding, keyID string) ([]byte, error) {
	if binding.TeamID <= 0 || binding.WorkspaceID <= 0 || binding.CredentialID <= 0 || binding.Version < 1 || !application.KindValid(binding.Kind) || !keyIDValid(keyID) {
		return nil, ErrUnavailable
	}
	return common.Marshal([]any{"aivale/credential/v1", binding.TeamID, binding.WorkspaceID, binding.CredentialID, binding.Kind, keyID, binding.Version})
}

func (keyring *Keyring) Seal(binding application.SecretBinding, plaintext []byte) (string, string, error) {
	if keyring == nil || len(plaintext) < 1 || len(plaintext) > application.MaxSecretBytes {
		return "", "", ErrUnavailable
	}
	material, found := keyring.keys[keyring.active]
	if !found {
		return "", "", ErrUnavailable
	}
	aad, err := credentialAAD(binding, keyring.active)
	if err != nil {
		return "", "", ErrUnavailable
	}
	sealed := material.encryption.Seal(nil, nil, plaintext, aad)
	return "v1." + base64.RawStdEncoding.EncodeToString(sealed), keyring.active, nil
}

func (keyring *Keyring) Open(binding application.SecretBinding, payload, keyID string) ([]byte, error) {
	if keyring == nil || len(payload) > 16*1024 {
		return nil, ErrUnavailable
	}
	material, found := keyring.keys[keyID]
	encoded, versioned := strings.CutPrefix(payload, "v1.")
	if !found || !versioned {
		return nil, ErrUnavailable
	}
	aad, err := credentialAAD(binding, keyID)
	if err != nil {
		return nil, ErrUnavailable
	}
	sealed, err := base64.RawStdEncoding.Strict().DecodeString(encoded)
	if err != nil || len(sealed) <= material.encryption.Overhead() {
		return nil, ErrUnavailable
	}
	plaintext, err := material.encryption.Open(nil, nil, sealed, aad)
	if err != nil || len(plaintext) > application.MaxSecretBytes {
		clear(plaintext)
		return nil, ErrUnavailable
	}
	return plaintext, nil
}

// Fingerprint authenticates a normalized creation intent without persisting a
// dictionary-testable secret hash. Its key is distinct from the AES key.
func (keyring *Keyring) Fingerprint(keyID string, input []byte) (string, error) {
	if keyring == nil {
		return "", ErrUnavailable
	}
	material, found := keyring.keys[keyID]
	if !found {
		return "", ErrUnavailable
	}
	mac := hmac.New(sha256.New, material.digest[:])
	_, _ = mac.Write(input)
	return hex.EncodeToString(mac.Sum(nil)), nil
}
