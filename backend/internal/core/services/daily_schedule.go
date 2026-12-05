package services

import (
	"context"
	"time"
)

// Clock is the time source RunDaily waits on. Production code passes
// SystemClock; tests pass a fake so a run "at 3 AM" needs no sleeping.
type Clock interface {
	Now() time.Time
	After(d time.Duration) <-chan time.Time
}

type systemClock struct{}

func (systemClock) Now() time.Time                         { return time.Now() }
func (systemClock) After(d time.Duration) <-chan time.Time { return time.After(d) }

// SystemClock is the real clock.
var SystemClock Clock = systemClock{}

// NextDailyRun returns the first hourUTC:00:00 UTC strictly after now. A fixed
// UTC hour never shifts with daylight saving, so a job set to 08:00 UTC runs at
// 3 AM US Eastern in winter and 4 AM in summer.
func NextDailyRun(now time.Time, hourUTC int) time.Time {
	n := now.UTC()
	next := time.Date(n.Year(), n.Month(), n.Day(), hourUTC, 0, 0, 0, time.UTC)
	if !next.After(n) {
		next = next.AddDate(0, 0, 1)
	}
	return next
}

// RunDaily calls fn at hourUTC:00 UTC every day until ctx is done. It does not
// run fn at start: a process that starts at 2 PM waits for the next 08:00, so a
// deploy never triggers the job by itself. fn's own errors are its concern; the
// loop always schedules the next day.
func RunDaily(ctx context.Context, clock Clock, hourUTC int, fn func(context.Context)) {
	after := clock.Now()
	for {
		next := NextDailyRun(after, hourUTC)
		select {
		case <-ctx.Done():
			return
		case <-clock.After(next.Sub(clock.Now())):
		}
		// select picks at random when the timer and Done are both ready.
		if ctx.Err() != nil {
			return
		}
		fn(ctx)
		// Count from the planned time, so a timer that fires a few microseconds
		// early cannot schedule the same run twice. If the clock has jumped well
		// past it (a suspended machine woke after days), count from now instead:
		// one run catches up, not one per missed day.
		after = next
		if now := clock.Now(); now.After(after) {
			after = now
		}
	}
}
