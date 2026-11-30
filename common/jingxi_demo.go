package common

import "os"

func JingxiDemoEnabled() bool {
	return os.Getenv("JINGXI_DEMO") == "true"
}
