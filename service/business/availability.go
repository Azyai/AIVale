package business

import (
	"os"
	"strconv"
)

// Enabled is an explicit deployment opt-in; the Agent platform gate still applies.
func Enabled() bool {
	enabled, err := strconv.ParseBool(os.Getenv("AGENT_BUSINESS_ENABLED"))
	return err == nil && enabled
}
