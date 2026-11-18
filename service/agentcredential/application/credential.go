// Package application implements write-only credential lifecycle use cases.
package application

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"slices"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"

	"github.com/QuantumNous/new-api/common"
	agenttypes "github.com/QuantumNous/new-api/types/agent"
)

// Base64 plus the AEAD envelope must fit the planned 16 KiB ciphertext limit.
const MaxSecretBytes = 12000

type Metadata struct {
	AffectedConnections                               []string `json:"-"`
	ID, Revision, SecretVersion, CreatedAt, UpdatedAt int64    `json:"-"`
	Name, Kind, Status, DisplayHint                   string   `json:"-"`
	AllowedHosts                                      []string `json:"-"`
	ExpiresAt, LastUsedAt                             *int64   `json:"-"`
}

type Record struct {
	Metadata                          Metadata `json:"-"`
	TeamID, WorkspaceID               int64    `json:"-"`
	EncryptedPayload, EncryptionKeyID string   `json:"-"`
}

type SecretBinding struct {
	TeamID, WorkspaceID, CredentialID, Version int64  `json:"-"`
	Kind                                       string `json:"-"`
}

func (record Record) Binding() SecretBinding {
	return SecretBinding{TeamID: record.TeamID, WorkspaceID: record.WorkspaceID, CredentialID: record.Metadata.ID, Kind: record.Metadata.Kind, Version: record.Metadata.SecretVersion}
}

type Vault interface {
	ActiveKeyID() string
	Seal(SecretBinding, []byte) (payload, keyID string, err error)
	Open(SecretBinding, string, string) ([]byte, error)
	Fingerprint(string, []byte) (string, error)
}

type Query struct {
	Page, PageSize int
	Kind, Status   string
}

type Receipt struct {
	Record                   Metadata
	DigestKeyID, RequestHash string
	ExpiresAt                int64
}

type Transaction interface {
	List(Query) ([]Metadata, int64, error)
	Lock(int64) (Record, error)
	Insert(Metadata) (Record, error)
	Save(Record, int64, int64) error
	FindReceipt(string) (*Receipt, error)
	SaveReceipt(string, Receipt) (int64, error)
	Audit(Record, string, int64, string, string) error
	ConnectionReferences(int64) ([]string, error)
}

type Repository interface {
	WithWorkspace(context.Context, int64, bool, func(Transaction) error) error
}

type Service struct {
	repo  Repository
	vault Vault
}

func New(repo Repository, vault Vault) *Service { return &Service{repo: repo, vault: vault} }

func KindValid(value string) bool {
	return slices.Contains([]string{"api_key", "bearer", "oauth", "webhook_hmac"}, value)
}

func (service *Service) available() bool {
	return service != nil && service.repo != nil
}

func (service *Service) secretReady() bool {
	return service.available() && service.vault != nil && service.vault.ActiveKeyID() != ""
}

func NameValid(value string) bool {
	return utf8.ValidString(value) && len(value) <= 512 && utf8.RuneCountInString(value) <= 128 && strings.TrimSpace(value) != "" && !strings.ContainsFunc(value, unicode.IsControl)
}

func SecretValid(value []byte) bool {
	if len(value) < 1 || len(value) > MaxSecretBytes || !utf8.Valid(value) {
		return false
	}
	text := string(value)
	return strings.TrimSpace(text) != "" && strings.Trim(text, "*• ") != "" && !strings.ContainsFunc(text, unicode.IsControl)
}

// CanonicalHosts accepts exact DNS names, never URLs, ports or wildcards.
// Permission to send a credential does not authorize DNS/IP/network access.
func CanonicalHosts(values []string) ([]string, error) {
	if len(values) < 1 || len(values) > 16 {
		return nil, agenttypes.NewInvalidArgument("allowed_hosts", "Provide 1 to 16 exact DNS hostnames")
	}
	result := make([]string, 0, len(values))
	for _, input := range values {
		host := strings.ToLower(input)
		if len(host) < 3 || len(host) > 253 || !strings.Contains(host, ".") {
			return nil, agenttypes.NewInvalidArgument("allowed_hosts", "Use exact DNS hostnames without URLs, ports or wildcards")
		}
		for label := range strings.SplitSeq(host, ".") {
			if len(label) < 1 || len(label) > 63 || label[0] == '-' || label[len(label)-1] == '-' {
				return nil, agenttypes.NewInvalidArgument("allowed_hosts", "Use valid DNS hostname labels")
			}
			for _, c := range []byte(label) {
				if !(c >= 'a' && c <= 'z' || c >= '0' && c <= '9' || c == '-') {
					return nil, agenttypes.NewInvalidArgument("allowed_hosts", "Use exact ASCII DNS hostnames")
				}
			}
		}
		result = append(result, host)
	}
	slices.Sort(result)
	return slices.Compact(result), nil
}

func (service *Service) List(ctx context.Context, workspaceID int64, query Query) ([]Metadata, int64, error) {
	if !service.available() {
		return nil, 0, agenttypes.NewError(agenttypes.RuntimeUnavailable, nil)
	}
	if query.Page < 1 || query.Page > 1000000 || query.PageSize < 1 || query.PageSize > 100 || query.Kind != "" && !KindValid(query.Kind) ||
		query.Status != "" && !slices.Contains([]string{"active", "revoked", "expired"}, query.Status) {
		return nil, 0, agenttypes.NewInvalidArgument("query", "Credential filters or pagination are invalid")
	}
	var rows []Metadata
	var total int64
	err := service.repo.WithWorkspace(ctx, workspaceID, true, func(tx Transaction) error {
		var err error
		rows, total, err = tx.List(query)
		return err
	})
	return rows, total, err
}

type CreateInput struct {
	Name, Kind, IdempotencyKey string   `json:"-"`
	Secret                     []byte   `json:"-"`
	AllowedHosts               []string `json:"-"`
	ExpiresAt                  *int64   `json:"-"`
}

type CreateResult struct {
	Metadata             Metadata
	IdempotencyExpiresAt int64
}

func (service *Service) Create(ctx context.Context, workspaceID int64, input CreateInput, requestID string) (CreateResult, error) {
	var result CreateResult
	if !service.available() {
		return result, agenttypes.NewError(agenttypes.RuntimeUnavailable, nil)
	}
	if !NameValid(input.Name) || !KindValid(input.Kind) || !SecretValid(input.Secret) {
		return result, agenttypes.NewInvalidArgument("credential", "Provide a valid name, credential kind and non-placeholder secret")
	}
	hosts, err := CanonicalHosts(input.AllowedHosts)
	if err != nil {
		return result, err
	}
	if input.ExpiresAt != nil && (*input.ExpiresAt <= time.Now().UnixMilli() || *input.ExpiresAt > agenttypes.MaxSafeInteger) {
		return result, agenttypes.NewInvalidArgument("expires_at", "Expiry must be a future safe Unix millisecond value")
	}
	if len(input.IdempotencyKey) < 16 || len(input.IdempotencyKey) > 128 || strings.ContainsFunc(input.IdempotencyKey, func(c rune) bool { return c < 0x21 || c > 0x7e }) {
		return result, agenttypes.NewInvalidArgument("idempotency_key", "Provide 16 to 128 visible ASCII characters")
	}
	keySum := sha256.Sum256([]byte(input.IdempotencyKey))
	keyHash := hex.EncodeToString(keySum[:])
	// Secret is transient here. Only its separately keyed HMAC enters storage.
	intent, err := common.Marshal([]any{strings.TrimSpace(input.Name), input.Kind, hosts, input.ExpiresAt, input.Secret})
	if err != nil {
		return result, agenttypes.NewError(agenttypes.InternalError, nil)
	}
	defer clear(intent)
	err = service.repo.WithWorkspace(ctx, workspaceID, false, func(tx Transaction) error {
		result = CreateResult{}
		if !service.secretReady() {
			return agenttypes.NewError(agenttypes.RuntimeUnavailable, nil)
		}
		stored, err := tx.FindReceipt(keyHash)
		if err != nil {
			return err
		}
		keyID := service.vault.ActiveKeyID()
		if stored != nil {
			keyID = stored.DigestKeyID
		}
		requestHash, err := service.vault.Fingerprint(keyID, intent)
		if err != nil {
			return agenttypes.NewError(agenttypes.RuntimeUnavailable, nil)
		}
		if stored != nil {
			if stored.RequestHash != requestHash {
				return agenttypes.NewError(agenttypes.IdempotencyConflict, nil)
			}
			if stored.ExpiresAt <= time.Now().UnixMilli() {
				return agenttypes.NewError(agenttypes.InvalidState, nil)
			}
			current, err := tx.Lock(stored.Record.ID)
			if err != nil {
				return err
			}
			if current.Metadata.Revision != stored.Record.Revision || current.Metadata.Status != "active" || expired(current.Metadata) {
				return agenttypes.NewError(agenttypes.InvalidState, nil)
			}
			result = CreateResult{Metadata: current.Metadata, IdempotencyExpiresAt: stored.ExpiresAt}
			return nil
		}
		record, err := tx.Insert(Metadata{Name: strings.TrimSpace(input.Name), Kind: input.Kind, Status: "active", DisplayHint: "********", AllowedHosts: hosts, ExpiresAt: input.ExpiresAt})
		if err != nil {
			return err
		}
		record.EncryptedPayload, record.EncryptionKeyID, err = service.vault.Seal(record.Binding(), input.Secret)
		if err != nil {
			return agenttypes.NewError(agenttypes.RuntimeUnavailable, nil)
		}
		if err := tx.Save(record, 1, 1); err != nil {
			return err
		}
		if err := tx.Audit(record, "credential.create", 0, "", requestID); err != nil {
			return err
		}
		expiresAt, err := tx.SaveReceipt(keyHash, Receipt{Record: record.Metadata, DigestKeyID: keyID, RequestHash: requestHash})
		result = CreateResult{Metadata: record.Metadata, IdempotencyExpiresAt: expiresAt}
		return err
	})
	return result, err
}

type ChangeInput struct {
	ExpectedRevision int64     `json:"-"`
	Name             *string   `json:"-"`
	AllowedHosts     *[]string `json:"-"`
	Secret           []byte    `json:"-"`
	Reason           string    `json:"-"`
}

func expired(metadata Metadata) bool {
	return metadata.ExpiresAt != nil && *metadata.ExpiresAt <= time.Now().UnixMilli()
}

// Change handles metadata, rotation and permanent revocation. Revocation and
// metadata reads remain available without decryption keys.
func (service *Service) Change(ctx context.Context, workspaceID, credentialID int64, operation string, input ChangeInput, requestID string) (Metadata, error) {
	var result Metadata
	if !service.available() {
		return result, agenttypes.NewError(agenttypes.RuntimeUnavailable, nil)
	}
	if credentialID <= 0 || input.ExpectedRevision < 1 || input.ExpectedRevision >= agenttypes.MaxSafeInteger ||
		!slices.Contains([]string{"credential.update", "credential.rotate", "credential.revoke"}, operation) {
		return result, agenttypes.NewInvalidArgument("expected_revision", "Provide a positive safe revision")
	}
	if operation == "credential.update" && (input.Name == nil && input.AllowedHosts == nil || input.Name != nil && !NameValid(*input.Name)) {
		return result, agenttypes.NewInvalidArgument("metadata", "Provide a valid name or allowed host list")
	}
	if operation == "credential.rotate" && !SecretValid(input.Secret) {
		return result, agenttypes.NewInvalidArgument("new_secret", "Provide a non-placeholder secret within the size limit")
	}
	reasonHash := ""
	if operation != "credential.update" {
		reason := strings.TrimSpace(input.Reason)
		if reason == "" || !utf8.ValidString(reason) || len(reason) > 1024 || strings.ContainsRune(reason, 0) {
			return result, agenttypes.NewInvalidArgument("reason", "Provide a nonempty reason of at most 1024 UTF-8 bytes")
		}
		sum := sha256.Sum256([]byte(reason))
		reasonHash = hex.EncodeToString(sum[:])
	}
	var hosts []string
	var err error
	if input.AllowedHosts != nil {
		hosts, err = CanonicalHosts(*input.AllowedHosts)
		if err != nil {
			return result, err
		}
	}
	var affectedConnections []string
	err = service.repo.WithWorkspace(ctx, workspaceID, operation == "credential.revoke", func(tx Transaction) error {
		record, err := tx.Lock(credentialID)
		if err != nil {
			return err
		}
		if operation == "credential.revoke" {
			affectedConnections, err = tx.ConnectionReferences(credentialID)
			if err != nil {
				return err
			}
		}
		previous := record.Metadata.Revision
		if operation == "credential.revoke" && record.Metadata.Status == "revoked" && (input.ExpectedRevision == previous || input.ExpectedRevision == previous-1) {
			result = record.Metadata
			return nil
		}
		if previous != input.ExpectedRevision {
			return agenttypes.NewError(agenttypes.DraftRevisionConflict, nil)
		}
		if record.Metadata.Status != "active" && !(operation == "credential.revoke" && record.Metadata.Status == "expired") || operation != "credential.revoke" && expired(record.Metadata) {
			return agenttypes.NewError(agenttypes.InvalidState, nil)
		}
		oldVersion := record.Metadata.SecretVersion
		switch operation {
		case "credential.update":
			if input.Name != nil {
				record.Metadata.Name = strings.TrimSpace(*input.Name)
			}
			if input.AllowedHosts != nil {
				record.Metadata.AllowedHosts = hosts
			}
		case "credential.rotate":
			if !service.secretReady() || oldVersion >= agenttypes.MaxSafeInteger {
				return agenttypes.NewError(agenttypes.RuntimeUnavailable, nil)
			}
			record.Metadata.SecretVersion++
			record.EncryptedPayload, record.EncryptionKeyID, err = service.vault.Seal(record.Binding(), input.Secret)
			if err != nil {
				return agenttypes.NewError(agenttypes.RuntimeUnavailable, nil)
			}
		case "credential.revoke":
			record.Metadata.Status = "revoked"
		}
		record.Metadata.Revision++
		record.Metadata.UpdatedAt = time.Now().UnixMilli()
		if err := tx.Save(record, previous, oldVersion); err != nil {
			return err
		}
		if err := tx.Audit(record, operation, previous, reasonHash, requestID); err != nil {
			return err
		}
		result = record.Metadata
		return nil
	})
	result.AffectedConnections = affectedConnections
	return result, err
}

// WithSecret is an internal administrator-only consumption boundary, not an
// HTTP read API. Later MCP binding authorization must be implemented before
// granting developer/operator or worker use. No network runs inside SQL locks.
func (service *Service) WithSecret(ctx context.Context, workspaceID, credentialID int64, host string, consume func([]byte) error, requestID string) error {
	return service.WithSecretVersion(ctx, workspaceID, credentialID, host, 0, consume, requestID)
}

// WithSecretVersion additionally fences a connector's previously authorized
// metadata snapshot. Network callbacks still run after the transaction commits.
func (service *Service) WithSecretVersion(ctx context.Context, workspaceID, credentialID int64, host string, expectedVersion int64, consume func([]byte) error, requestID string) error {
	if !service.available() || consume == nil {
		return agenttypes.NewError(agenttypes.RuntimeUnavailable, nil)
	}
	var plaintext []byte
	defer func() { clear(plaintext) }()
	err := service.repo.WithWorkspace(ctx, workspaceID, false, func(tx Transaction) error {
		clear(plaintext)
		plaintext = nil
		record, err := tx.Lock(credentialID)
		if err != nil {
			return err
		}
		if record.Metadata.Status != "active" || expired(record.Metadata) || !slices.Contains(record.Metadata.AllowedHosts, host) {
			return agenttypes.NewError(agenttypes.PermissionDenied, nil)
		}
		if expectedVersion != 0 && record.Metadata.SecretVersion != expectedVersion {
			return agenttypes.NewError(agenttypes.DraftRevisionConflict, nil)
		}
		if !service.secretReady() {
			return agenttypes.NewError(agenttypes.RuntimeUnavailable, nil)
		}
		plaintext, err = service.vault.Open(record.Binding(), record.EncryptedPayload, record.EncryptionKeyID)
		if err != nil {
			return agenttypes.NewError(agenttypes.RuntimeUnavailable, nil)
		}
		previous := record.Metadata.Revision
		if previous >= agenttypes.MaxSafeInteger {
			return agenttypes.NewError(agenttypes.InvalidState, nil)
		}
		now := time.Now().UnixMilli()
		record.Metadata.LastUsedAt, record.Metadata.UpdatedAt = &now, now
		record.Metadata.Revision++
		if err := tx.Save(record, previous, record.Metadata.SecretVersion); err != nil {
			return err
		}
		return tx.Audit(record, "credential.use", previous, "", requestID)
	})
	if err != nil {
		return err
	}
	if ctx.Err() != nil {
		return agenttypes.NewError(agenttypes.InternalError, nil)
	}
	if consume(plaintext) != nil {
		return agenttypes.NewError(agenttypes.ToolUpstreamError, nil)
	}
	return nil
}
