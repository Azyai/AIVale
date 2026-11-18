package application

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/base64"
	"strings"

	"github.com/QuantumNous/new-api/common"
	agenttypes "github.com/QuantumNous/new-api/types/agent"
)

const modelBrokerAudience = "aivale.agent.model.invoke.v1"

// This wire representation intentionally contains no funding Key or prompt.
// A MAC authenticates all claims before any of them can select a resource.
type modelBrokerGrant struct {
	Version         int                 `json:"v"`
	Audience        string              `json:"aud"`
	Fingerprint     string              `json:"worker"`
	IssuedAt        int64               `json:"iat_ms"`
	ExpiresAt       int64               `json:"exp_ms"`
	Identity        modelBrokerIdentity `json:"call"`
	LeaseOwner      string              `json:"owner"`
	ModelName       string              `json:"model"`
	ConfigHash      string              `json:"config"`
	PricingHash     string              `json:"pricing"`
	UpperBoundQuota int64               `json:"upper_quota"`
}

type modelBrokerIdentity struct {
	SiteID           int    `json:"site,omitempty"`
	WalletFunding    bool   `json:"wallet_funding,omitempty"`
	PersonalFunding  bool   `json:"personal_funding,omitempty"`
	TeamID           int64  `json:"team"`
	WorkspaceID      int64  `json:"workspace"`
	RunID            int64  `json:"run"`
	StepID           int64  `json:"step"`
	AgentID          int64  `json:"agent"`
	AgentVersionID   int64  `json:"version"`
	ExecutionUserID  int64  `json:"user"`
	FundingTokenID   int64  `json:"funding"`
	CallerTokenID    *int64 `json:"caller,omitempty"`
	LogicalCallID    string `json:"logical_call"`
	Attempt          int64  `json:"attempt"`
	LeaseEpoch       int64  `json:"epoch"`
	GatewayRequestID string `json:"gateway_request"`
	RequestHash      string `json:"request_hash"`
}

func brokerClaimIdentity(identity agenttypes.ModelCallIdentity) modelBrokerIdentity {
	return modelBrokerIdentity{identity.SiteID, identity.WalletFunding, identity.PersonalFunding, identity.TeamID, identity.WorkspaceID, identity.RunID, identity.StepID, identity.AgentID, identity.AgentVersionID, identity.ExecutionUserID,
		identity.FundingTokenID, identity.CallerTokenID, identity.LogicalCallID, identity.Attempt, identity.LeaseEpoch, identity.GatewayRequestID, identity.RequestHash}
}

func (identity modelBrokerIdentity) identity() agenttypes.ModelCallIdentity {
	return agenttypes.ModelCallIdentity{SiteID: identity.SiteID, WalletFunding: identity.WalletFunding, PersonalFunding: identity.PersonalFunding, TeamID: identity.TeamID, WorkspaceID: identity.WorkspaceID, RunID: identity.RunID, StepID: identity.StepID, AgentID: identity.AgentID,
		AgentVersionID: identity.AgentVersionID, ExecutionUserID: identity.ExecutionUserID, FundingTokenID: identity.FundingTokenID, CallerTokenID: identity.CallerTokenID, LogicalCallID: identity.LogicalCallID,
		Attempt: identity.Attempt, LeaseEpoch: identity.LeaseEpoch, GatewayRequestID: identity.GatewayRequestID, RequestHash: identity.RequestHash}
}

func (broker *ModelBroker) signGrant(grant modelBrokerGrant) (string, error) {
	encoded, err := common.Marshal(grant)
	if err != nil {
		return "", agenttypes.NewError(agenttypes.InternalError, nil)
	}
	payload := base64.RawURLEncoding.EncodeToString(encoded)
	mac := hmac.New(sha256.New, broker.secret)
	_, _ = mac.Write([]byte("agent-capability-v1." + payload))
	return payload + "." + base64.RawURLEncoding.EncodeToString(mac.Sum(nil)), nil
}

func (broker *ModelBroker) verifyGrant(fingerprint, token string) (modelBrokerGrant, error) {
	var grant modelBrokerGrant
	denied := agenttypes.NewError(agenttypes.AuthRequired, nil)
	if !budgetDigestValid(fingerprint) || len(token) > 4096 {
		return grant, denied
	}
	payload, signature, ok := strings.Cut(token, ".")
	if !ok || payload == "" || strings.Contains(signature, ".") {
		return grant, denied
	}
	provided, err := base64.RawURLEncoding.DecodeString(signature)
	if err != nil || len(provided) != sha256.Size || base64.RawURLEncoding.EncodeToString(provided) != signature {
		return grant, denied
	}
	mac := hmac.New(sha256.New, broker.secret)
	_, _ = mac.Write([]byte("agent-capability-v1." + payload))
	if !hmac.Equal(provided, mac.Sum(nil)) {
		return grant, denied
	}
	encoded, err := base64.RawURLEncoding.DecodeString(payload)
	if err != nil || base64.RawURLEncoding.EncodeToString(encoded) != payload {
		return grant, denied
	}
	if _, err := common.UnmarshalJSONObjectStrict(encoded); err != nil || common.Unmarshal(encoded, &grant) != nil {
		return modelBrokerGrant{}, denied
	}
	now := broker.clock()
	if grant.Version != 1 || grant.Audience != modelBrokerAudience || grant.Fingerprint != fingerprint || grant.IssuedAt < 1 || grant.IssuedAt > now || grant.ExpiresAt <= now ||
		grant.ExpiresAt <= grant.IssuedAt || grant.ExpiresAt-grant.IssuedAt > 30000 || grant.ExpiresAt > agenttypes.MaxSafeInteger ||
		!agenttypes.RunLeaseOwnerValid(grant.LeaseOwner) || agenttypes.ValidateModelCallIdentity(grant.Identity.identity()) != nil ||
		grant.Identity.Attempt != 1 || !budgetDigestValid(grant.ConfigHash) || !budgetDigestValid(grant.PricingHash) || grant.UpperBoundQuota < 0 || grant.UpperBoundQuota > common.MaxQuota {
		return modelBrokerGrant{}, denied
	}
	return grant, nil
}
