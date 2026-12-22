package service

import "time"

// Use the same Beijing calendar for rankings and account usage on every node.
var beijingLocation = time.FixedZone("Asia/Shanghai", 8*60*60)

func beijingPeriodStart(period string, at time.Time) time.Time {
	local := at.In(beijingLocation)
	year, month, day := local.Date()
	switch period {
	case "week":
		day -= (int(local.Weekday()) + 6) % 7
	case "month":
		day = 1
	case "quarter":
		month -= (month - 1) % 3
		day = 1
	case "year":
		month, day = time.January, 1
	}
	return time.Date(year, month, day, 0, 0, 0, 0, beijingLocation)
}

// UserUsagePeriod returns [start, end) for the calendar period containing date.
// An omitted date selects the current period.
func UserUsagePeriod(period, date string, now time.Time) (start, end time.Time, ok bool) {
	anchor := now
	if date != "" {
		var err error
		anchor, err = time.ParseInLocation(time.DateOnly, date, beijingLocation)
		if err != nil || anchor.Year() < 1970 || anchor.After(now) {
			return time.Time{}, time.Time{}, false
		}
	}
	start = beijingPeriodStart(period, anchor)
	switch period {
	case "week":
		end = start.AddDate(0, 0, 7)
	case "month":
		end = start.AddDate(0, 1, 0)
	case "quarter":
		end = start.AddDate(0, 3, 0)
	default:
		return time.Time{}, time.Time{}, false
	}
	return start, end, true
}
