package model

// AgentScope carries server-resolved resource ownership. These identifiers are
// not proof of authorization; callers must verify membership and resource
// access before binding a scope. This value object is not an ORM model.
type AgentScope struct {
	TeamID      int64 `json:"-"`
	WorkspaceID int64 `json:"-"`
}

// AgentRunWalletSource is derived from an already authorized resource scope.
// It does not authorize that scope or select a fallback wallet.
func AgentRunWalletSource(teamID int64) string { return "wallet" }

// AgentRunFundingSourceMatches preserves receipts from completed legacy Team
// calls. New calls always use wallet, while old evidence is never rewritten.
func AgentRunFundingSourceMatches(teamID int64, source string) bool {
	return source == "wallet" || teamID > 0 && source == "team_wallet"
}
