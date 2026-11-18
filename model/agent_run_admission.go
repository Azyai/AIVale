package model

import (
	"bytes"
	"encoding/hex"
	"errors"
	"strconv"
	"strings"
	"time"

	"github.com/QuantumNous/new-api/common"
	agenttypes "github.com/QuantumNous/new-api/types/agent"
	"gorm.io/gorm"
	"gorm.io/gorm/logger"
)

// AgentRunExecutionAuth is an internal, non-transferable admission ceiling.
// Login identifiers, digests and IPs never belong in an event or public DTO.
type AgentRunExecutionAuth struct {
	SchemaVersion   int    `json:"schema_version"`
	Admission       string `json:"admission"`
	SubjectType     string `json:"subject_type"`
	SubjectID       string `json:"subject_id"`
	TeamID          string `json:"team_id"`
	WorkspaceID     string `json:"workspace_id"`
	AgentID         string `json:"agent_id"`
	AgentVersionID  string `json:"agent_version_id"`
	FundingTokenID  string `json:"funding_token_id"`
	PersonalFunding bool   `json:"personal_funding,omitempty"`
	Mode            string `json:"mode,omitempty"`
	SessionID       string `json:"session_id,omitempty"`
	SessionVersion  string `json:"session_version,omitempty"`
	UserAuthVersion string `json:"user_auth_version,omitempty"`
	CallerTokenID   string `json:"caller_token_id,omitempty"`
	GrantID         string `json:"grant_id,omitempty"`
	GrantRevision   string `json:"grant_revision,omitempty"`
	ClientIP        string `json:"client_ip,omitempty"`
	KeyDigest       string `json:"key_digest,omitempty"`
}

func AgentRunExecutionAuthSnapshot(run *AgentRun, session AuthSessionIdentity, token AgentModelTokenIdentity, grant *AgentRunTokenFacts, personalFunding bool) (string, error) {
	if run == nil || personalFunding && (run.TeamID <= 0 || token.Valid() || run.CallerTokenID != nil) {
		return "", ErrAgentRunInvalid
	}
	auth := AgentRunExecutionAuth{SchemaVersion: 2, Admission: "execution", SubjectType: "session", SubjectID: strconv.FormatInt(run.CreatedBy, 10), TeamID: strconv.FormatInt(run.TeamID, 10), WorkspaceID: strconv.FormatInt(run.WorkspaceID, 10), AgentID: strconv.FormatInt(run.AgentID, 10), AgentVersionID: strconv.FormatInt(run.AgentVersionID, 10), FundingTokenID: strconv.FormatInt(run.FundingTokenID, 10), Mode: run.Mode}
	auth.PersonalFunding = personalFunding
	if run.FundingTokenID == 0 {
		if token.Valid() || run.CallerTokenID != nil || personalFunding != (run.TeamID > 0) {
			return "", ErrAgentRunInvalid
		}
		auth.SchemaVersion = 3
	}
	if token.Valid() {
		if grant == nil || grant.GrantID == nil || token.tokenID != run.FundingTokenID || run.CallerTokenID == nil || *run.CallerTokenID != token.tokenID || token.userID != run.CreatedBy || token.teamID != run.TeamID {
			return "", ErrAgentRunInvalid
		}
		auth.SubjectType = "model_token"
		auth.CallerTokenID = strconv.FormatInt(token.tokenID, 10)
		auth.GrantID = strconv.FormatInt(*grant.GrantID, 10)
		auth.GrantRevision = strconv.FormatInt(grant.GrantRevision, 10)
		auth.ClientIP = token.clientIP
		auth.KeyDigest = hex.EncodeToString(token.keyDigest[:])
	} else {
		if int64(session.UserID) != run.CreatedBy || session.SessionID == "" || session.UserAuthVersion <= 0 || session.SessionVersion <= 0 {
			return "", ErrAgentRunInvalid
		}
		auth.SessionID = session.SessionID
		auth.SessionVersion = strconv.FormatInt(session.SessionVersion, 10)
		auth.UserAuthVersion = strconv.FormatInt(session.UserAuthVersion, 10)
	}
	encoded, err := common.Marshal(auth)
	if err != nil {
		return "", err
	}
	return string(encoded), nil
}

// ReadAgentRunExecutionAuth strictly decodes a persisted ceiling. v1 remains
// readable solely for internal synthetic Runs; no production creator emits it.
func ReadAgentRunExecutionAuth(run *AgentRun) (*AgentRunExecutionAuth, error) {
	if run == nil || len(run.AuthSnapshotJSON) > 16*1024 {
		return nil, ErrAgentRunInvalid
	}
	fields, err := common.UnmarshalJSONObjectStrict([]byte(run.AuthSnapshotJSON))
	if err != nil {
		return nil, ErrAgentRunInvalid
	}
	var auth AgentRunExecutionAuth
	if common.UnmarshalJsonStr(run.AuthSnapshotJSON, &auth) != nil || auth.Admission != "execution" {
		return nil, ErrAgentRunInvalid
	}
	for _, ref := range []struct {
		name  string
		value int64
	}{{"subject_id", run.CreatedBy}, {"team_id", run.TeamID}, {"workspace_id", run.WorkspaceID}, {"agent_id", run.AgentID}, {"agent_version_id", run.AgentVersionID}, {"funding_token_id", run.FundingTokenID}} {
		encoded, _ := common.Marshal(strconv.FormatInt(ref.value, 10))
		if (ref.value < 0 || ref.value == 0 && ref.name != "team_id" && !(ref.name == "funding_token_id" && auth.SchemaVersion == 3)) || !bytes.Equal(bytes.TrimSpace(fields[ref.name]), encoded) {
			return nil, ErrAgentRunInvalid
		}
	}
	if auth.SchemaVersion == 1 {
		if run.TeamID == 0 || len(fields) != 9 || auth.SubjectType != "session" || run.CallerTokenID != nil || run.Mode != "production" ||
			!bytes.Equal(bytes.TrimSpace(fields["schema_version"]), []byte("1")) || !bytes.Equal(bytes.TrimSpace(fields["admission"]), []byte(`"execution"`)) || !bytes.Equal(bytes.TrimSpace(fields["subject_type"]), []byte(`"session"`)) {
			return nil, ErrAgentRunInvalid
		}
		return &auth, nil
	}
	if (auth.SchemaVersion != 2 && auth.SchemaVersion != 3) || auth.Mode != run.Mode || (run.Mode != "production" && run.Mode != "debug") {
		return nil, ErrAgentRunInvalid
	}
	if auth.SchemaVersion == 3 && (auth.SubjectType != "session" || run.FundingTokenID != 0 || run.CallerTokenID != nil || auth.PersonalFunding != (run.TeamID > 0)) {
		return nil, ErrAgentRunInvalid
	}
	positive := func(s string) bool {
		n, e := strconv.ParseInt(s, 10, 64)
		return e == nil && n > 0 && n <= agenttypes.MaxSafeInteger && strconv.FormatInt(n, 10) == s
	}
	if auth.SubjectType == "session" {
		fieldCount := 13
		if auth.PersonalFunding {
			if run.TeamID <= 0 {
				return nil, ErrAgentRunInvalid
			}
			fieldCount++
		}
		if len(fields) != fieldCount || run.CallerTokenID != nil || auth.SessionID == "" || len(auth.SessionID) > 64 || strings.HasPrefix(auth.SessionID, "pat:") || !positive(auth.SessionVersion) || !positive(auth.UserAuthVersion) {
			return nil, ErrAgentRunInvalid
		}
	} else if auth.SubjectType == "model_token" {
		if len(fields) != 15 || run.Mode != "production" || run.CallerTokenID == nil || *run.CallerTokenID != run.FundingTokenID || auth.CallerTokenID != strconv.FormatInt(run.FundingTokenID, 10) || !positive(auth.GrantID) || !positive(auth.GrantRevision) || !agentDigestValid(auth.KeyDigest) || len(auth.ClientIP) < 1 || len(auth.ClientIP) > 64 {
			return nil, ErrAgentRunInvalid
		}
	} else {
		return nil, ErrAgentRunInvalid
	}
	// Exact field counts alone must not allow unknown names to replace optional
	// fields. Canonical reconstruction verifies the complete expected vocabulary.
	canonical, e := common.Marshal(auth)
	expected, e2 := common.UnmarshalJSONObjectStrict(canonical)
	if e != nil || e2 != nil || len(expected) != len(fields) {
		return nil, ErrAgentRunInvalid
	}
	for key, value := range expected {
		if !bytes.Equal(bytes.TrimSpace(fields[key]), value) {
			return nil, ErrAgentRunInvalid
		}
	}
	return &auth, nil
}

// AgentRunUsesAccountWallet accepts only the versioned server-created session
// snapshot. A zero token reference alone is never an authorization signal.
func AgentRunUsesAccountWallet(run *AgentRun) bool {
	auth, err := ReadAgentRunExecutionAuth(run)
	return err == nil && auth.SchemaVersion == 3
}

// AgentRunFundingTeamID derives the wallet from the immutable admission ceiling.
// Old snapshots omit personal_funding and keep their original resource-Team wallet.
func AgentRunFundingTeamID(run *AgentRun) (int64, error) {
	auth, err := ReadAgentRunExecutionAuth(run)
	if err != nil {
		return 0, err
	}
	if auth.PersonalFunding {
		return 0, nil
	}
	return run.TeamID, nil
}

func lockAgentRunExecutionFundingToken(tx *gorm.DB, run *AgentRun) error {
	fundingTeamID, err := AgentRunFundingTeamID(run)
	if err != nil {
		return err
	}
	if AgentRunUsesAccountWallet(run) {
		return RecheckAgentRunExecutionAuthority(tx, run)
	}
	var token AgentRunFundingToken
	err = lockForUpdate(tx).Table("tokens").Select("id", "status", "expired_time").
		Where("id = ? AND user_id = ? AND team_id = ? AND deleted_at IS NULL", run.FundingTokenID, run.CreatedBy, fundingTeamID).Take(&token).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return ErrAgentRunReference
	}
	if err != nil {
		return err
	}
	if token.Status != common.TokenStatusEnabled || token.ExpiredTime != -1 && token.ExpiredTime <= time.Now().Unix() {
		return ErrAgentRunReference
	}
	return nil
}

// RecheckAgentRunExecutionAuthority runs for Start and each broker action.
// It does not check available money: an already dispatched call may have
// legitimately consumed the last quota before the final funding-key lookup.
func RecheckAgentRunExecutionAuthority(db *gorm.DB, run *AgentRun) error {
	auth, err := ReadAgentRunExecutionAuth(run)
	if err != nil {
		return err
	}
	if auth.SchemaVersion == 1 {
		return nil
	}
	db = db.Session(&gorm.Session{NewDB: true, Logger: logger.Discard})
	if err := CheckSiteEnabled(db, run.SiteID); err != nil {
		return ErrAgentModelBrokerDenied
	}
	var actor User
	if err := db.Select("id", "site_id").Where("id = ? AND site_id = ?", run.CreatedBy, run.SiteID).Take(&actor).Error; err != nil {
		return ErrAgentModelBrokerDenied
	}
	if auth.SubjectType == "session" {
		sv, _ := strconv.ParseInt(auth.SessionVersion, 10, 64)
		uv, _ := strconv.ParseInt(auth.UserAuthVersion, 10, 64)
		var count int64
		err := db.Table("user_sessions AS s").Joins("JOIN users AS u ON u.id = s.user_id AND u.deleted_at IS NULL").Where("s.site_id = ? AND u.site_id = s.site_id", run.SiteID).Where(agentWorkspaceExactColumn(db, "s.sid")+" = ? AND s.user_id = ? AND s.version = ? AND s.user_auth_version = ? AND "+agentWorkspaceExactColumn(db, "s.status")+" = ? AND s.revoked_at = 0 AND s.expires_at > ? AND u.auth_version = ? AND u.status = ?", auth.SessionID, run.CreatedBy, sv, uv, UserSessionStatusActive, time.Now().Unix(), uv, common.UserStatusEnabled).Count(&count).Error
		if err != nil {
			return err
		}
		if count != 1 {
			return ErrAgentModelBrokerDenied
		}
		return nil
	}
	var identity AgentModelTokenIdentity
	identity.tokenID, identity.userID, identity.teamID, identity.clientIP = run.FundingTokenID, run.CreatedBy, run.TeamID, auth.ClientIP
	digest, _ := hex.DecodeString(auth.KeyDigest)
	copy(identity.keyDigest[:], digest)
	facts, err := LoadAgentRunTokenReadFacts(db, identity, run.WorkspaceID, "agent:run")
	if err != nil {
		if errors.Is(err, ErrTokenInvalid) || errors.Is(err, gorm.ErrRecordNotFound) {
			return ErrAgentModelBrokerDenied
		}
		return err
	}
	if facts.GrantID == nil || strconv.FormatInt(*facts.GrantID, 10) != auth.GrantID || strconv.FormatInt(facts.GrantRevision, 10) != auth.GrantRevision || facts.GrantScope != "agent:run" || facts.GrantStatus != AgentTokenGrantStatusActive ||
		!ValidAgentTokenGrantVersion(facts.GrantStatus, facts.GrantRevision, facts.GrantCreatedAt, facts.GrantUpdatedAt, facts.GrantExpiresAt, facts.GrantRevokedAt) || facts.GrantExpiresAt != nil && *facts.GrantExpiresAt <= time.Now().UnixMilli() {
		return ErrAgentModelBrokerDenied
	}
	return nil
}

// WithAgentRunTokenWriteFacts locks actor -> Team -> Workspace -> Token ->
// grant and rechecks the credential. It accepts only TokenAuth's typed identity.
func WithAgentRunTokenWriteFacts(db *gorm.DB, identity AgentModelTokenIdentity, workspaceID, agentID int64, apply func(*gorm.DB, *AgentWorkspaceWriteFacts, *AgentRunTokenFacts) error) error {
	if db == nil || !identity.Valid() || workspaceID != 0 || agentID <= 0 || apply == nil {
		return ErrAgentRunInvalid
	}
	if identity.teamID <= 0 {
		// Personal model credentials do not acquire an Agent workspace grant
		// by implication. This is a denied scope, not an internal failure.
		return agenttypes.NewError(agenttypes.PermissionDenied, nil)
	}
	return WithAgentRunJournal(db, func(tx *gorm.DB) error {
		var user User
		if err := lockForUpdate(tx).Select("id", "role", "status", "auth_version", "group", "site_id").Where("id = ? AND deleted_at IS NULL", identity.userID).Take(&user).Error; err != nil {
			return err
		}
		if user.Status != common.UserStatusEnabled || user.AuthVersion < 1 || !common.IsValidateRole(user.Role) {
			return ErrTokenInvalid
		}
		if err := CheckSiteEnabled(tx, user.SiteID); err != nil {
			return ErrTokenInvalid
		}
		var member TeamMember
		if err := lockForUpdate(tx).Where("user_id = ? AND team_id = ?", identity.userID, identity.teamID).Take(&member).Error; err != nil {
			return err
		}
		var team Team
		if err := lockForUpdate(tx).Select("id", "owner_user_id").Where("id = ?", identity.teamID).Take(&team).Error; err != nil {
			return err
		}
		var definition AgentDefinition
		if err := tx.Select("id", "workspace_id").Where("team_id = ? AND id = ? AND archived_at IS NULL", identity.teamID, agentID).Take(&definition).Error; err != nil {
			return err
		}
		facts := &AgentWorkspaceWriteFacts{SiteID: user.SiteID, UserID: identity.userID, ActorRole: user.Role, AgentModelGroup: user.Group, TeamID: identity.teamID, TeamOwnerUserID: int64(team.OwnerUserId), TeamMemberRole: member.Role}
		if err := LockAgentWorkspaceWriteTarget(tx, facts, definition.WorkspaceID); err != nil {
			return err
		}
		var token Token
		if err := lockForUpdate(tx).Select("id").Where("id = ? AND user_id = ? AND team_id = ? AND deleted_at IS NULL", identity.tokenID, identity.userID, identity.teamID).Take(&token).Error; err != nil {
			return err
		}
		var grant AgentTokenGrant
		err := lockForUpdate(tx).Where("token_id = ? AND team_id = ? AND workspace_id = ? AND resource_id = ? AND "+agentWorkspaceExactColumn(tx, "scope")+" = ? AND "+agentWorkspaceExactColumn(tx, "resource_type")+" = ?", identity.tokenID, identity.teamID, definition.WorkspaceID, definition.WorkspaceID, "agent:run", AgentTokenGrantResourceWorkspace).Take(&grant).Error
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return agenttypes.NewError(agenttypes.PermissionDenied, nil)
		}
		if err != nil {
			return err
		}
		access, err := LoadAgentRunTokenReadFacts(tx, identity, definition.WorkspaceID, "agent:run")
		if err != nil {
			return err
		}
		if access.GrantID == nil || *access.GrantID != grant.ID || access.GrantStatus != AgentTokenGrantStatusActive || !ValidAgentTokenGrantVersion(access.GrantStatus, access.GrantRevision, access.GrantCreatedAt, access.GrantUpdatedAt, access.GrantExpiresAt, access.GrantRevokedAt) || access.GrantExpiresAt != nil && *access.GrantExpiresAt <= time.Now().UnixMilli() {
			return agenttypes.NewError(agenttypes.PermissionDenied, nil)
		}
		return apply(tx, facts, access)
	})
}

// CreateLockedAgentRunExecution emits only a new v2 execution record. It never
// upgrades a metadata row and leaves funds and runtime dispatch to the broker.
func CreateLockedAgentRunExecution(tx *gorm.DB, facts *AgentWorkspaceWriteFacts, run *AgentRun) error {
	if !agentDraftWriteScopeValid(tx, facts) || run == nil || run.TeamID != facts.TeamID || run.WorkspaceID != facts.Workspace.ID || run.CreatedBy != facts.UserID {
		return ErrAgentRunInvalid
	}
	auth, err := ReadAgentRunExecutionAuth(run)
	if err != nil || (auth.SchemaVersion != 2 && auth.SchemaVersion != 3) {
		return ErrAgentRunInvalid
	}
	run.SiteID = facts.SiteID
	return tx.Session(&gorm.Session{Logger: logger.Discard}).Create(run).Error
}

// CreateLockedAgentDebugVersion freezes the exact draft without publishing it.
func CreateLockedAgentDebugVersion(tx *gorm.DB, facts *AgentWorkspaceWriteFacts, current *AgentDefinition, expectedRevision int64, inputSchema, outputSchema string) (*AgentVersion, error) {
	if !agentDraftWriteScopeValid(tx, facts) || current == nil || current.TeamID != facts.TeamID || current.WorkspaceID != facts.Workspace.ID || current.Status != AgentDefinitionStatusActive || current.Kind != AgentDefinitionKindSingle || current.NextVersion < 1 || current.NextVersion >= agenttypes.MaxSafeInteger || current.Revision < 1 || current.Revision >= agenttypes.MaxSafeInteger {
		return nil, ErrAgentDefinitionInvalid
	}
	if expectedRevision <= 0 || current.DraftRevision != expectedRevision {
		return nil, ErrAgentDefinitionRevision
	}
	version := &AgentVersion{TeamID: facts.TeamID, WorkspaceID: facts.Workspace.ID, AgentID: current.ID, CreatedBy: facts.UserID, VersionNo: current.NextVersion, VersionKind: AgentVersionKindDebug, SourceDraftRevision: expectedRevision, SchemaVersion: 1, ConfigJSON: current.DraftJSON, ConfigHash: current.DraftHash, InputSchemaJSON: inputSchema, OutputSchemaJSON: outputSchema}
	if err := tx.Create(version).Error; err != nil {
		return nil, err
	}
	changed := tx.Session(&gorm.Session{SkipHooks: true}).Model(&AgentDefinition{}).Where("id = ? AND team_id = ? AND workspace_id = ? AND revision = ? AND draft_revision = ? AND next_version = ? AND archived_at IS NULL", current.ID, facts.TeamID, facts.Workspace.ID, current.Revision, expectedRevision, current.NextVersion).Updates(map[string]any{"next_version": current.NextVersion + 1, "revision": current.Revision + 1, "updated_at": max(current.UpdatedAt, time.Now().UnixMilli()), "updated_by": facts.UserID})
	if changed.Error != nil {
		return nil, changed.Error
	}
	if changed.RowsAffected != 1 {
		return nil, ErrAgentDefinitionRevision
	}
	return version, nil
}

func agentRunVersionMatchesMode(run *AgentRun, kind string, published, revoked *int64, now int64) bool {
	if run == nil || revoked != nil {
		return false
	}
	return run.Mode == "production" && kind == AgentVersionKindRelease && published != nil && *published > 0 && *published <= now || run.Mode == "debug" && kind == AgentVersionKindDebug && published == nil
}
