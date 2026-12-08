package services_test

import (
	"context"
	"sync"
	"testing"
	"time"

	"github.com/CodeWarrior-debug/perspectize/backend/internal/core/services"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func utc(y int, m time.Month, d, h, min int) time.Time {
	return time.Date(y, m, d, h, min, 0, 0, time.UTC)
}

func TestNextDailyRun(t *testing.T) {
	tests := []struct {
		name string
		now  time.Time
		hour int
		want time.Time
	}{
		{"before today's run", utc(2026, 12, 5, 3, 0), 8, utc(2026, 12, 5, 8, 0)},
		{"exactly at the run time rolls to tomorrow", utc(2026, 12, 5, 8, 0), 8, utc(2026, 12, 6, 8, 0)},
		{"a minute after the run", utc(2026, 12, 5, 8, 1), 8, utc(2026, 12, 6, 8, 0)},
		{"afternoon", utc(2026, 12, 5, 14, 30), 8, utc(2026, 12, 6, 8, 0)},
		{"month end", utc(2026, 12, 31, 20, 0), 8, utc(2027, 1, 1, 8, 0)},
		{"midnight hour is valid", utc(2026, 12, 5, 23, 59), 0, utc(2026, 12, 6, 0, 0)},
		{"hour 23", utc(2026, 12, 5, 22, 0), 23, utc(2026, 12, 5, 23, 0)},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			assert.Equal(t, tt.want, services.NextDailyRun(tt.now, tt.hour))
		})
	}
}

func TestNextDailyRun_UsesUTCWhateverTheInputZone(t *testing.T) {
	// 2026-12-05 02:00 US Eastern (EST, UTC-5) is 07:00 UTC, an hour before the run.
	est := time.FixedZone("EST", -5*3600)
	got := services.NextDailyRun(time.Date(2026, 12, 5, 2, 0, 0, 0, est), 8)
	assert.Equal(t, utc(2026, 12, 5, 8, 0), got)
	// 08:00 UTC is 3 AM Eastern in winter.
	assert.Equal(t, 3, got.In(est).Hour())
}

// fakeClock lets a test decide when a wait ends. Each After call reports the
// requested duration on asked and then waits for the test to fire it.
type fakeClock struct {
	mu    sync.Mutex
	now   time.Time
	asked chan time.Duration
	fire  chan time.Time
}

func newFakeClock(now time.Time) *fakeClock {
	return &fakeClock{now: now, asked: make(chan time.Duration), fire: make(chan time.Time)}
}

func (c *fakeClock) Now() time.Time {
	c.mu.Lock()
	defer c.mu.Unlock()
	return c.now
}

func (c *fakeClock) After(d time.Duration) <-chan time.Time {
	c.asked <- d
	return c.fire
}

// advance moves the clock forward by d and ends the current wait.
func (c *fakeClock) advance(d time.Duration) {
	c.mu.Lock()
	c.now = c.now.Add(d)
	now := c.now
	c.mu.Unlock()
	c.fire <- now
}

func recv[T any](t *testing.T, ch <-chan T, what string) T {
	t.Helper()
	select {
	case v := <-ch:
		return v
	case <-time.After(2 * time.Second):
		require.FailNow(t, "timed out waiting for "+what)
		panic("unreachable")
	}
}

func TestRunDaily_RunsAtTheHourEveryDayAndNotAtStart(t *testing.T) {
	// 14:00 UTC on 5 Dec: 18 hours until the next 08:00.
	clock := newFakeClock(utc(2026, 12, 5, 14, 0))
	ran := make(chan time.Time, 4)
	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan struct{})
	go func() {
		defer close(done)
		services.RunDaily(ctx, clock, 8, func(context.Context) { ran <- clock.Now() })
	}()

	assert.Equal(t, 18*time.Hour, recv(t, clock.asked, "first wait"))
	select {
	case <-ran:
		t.Fatal("RunDaily must not run the job at start")
	default:
	}

	clock.advance(18 * time.Hour)
	assert.Equal(t, utc(2026, 12, 6, 8, 0), recv(t, ran, "first run"))

	// Next wait is a full day, so a run never repeats within the same hour.
	assert.Equal(t, 24*time.Hour, recv(t, clock.asked, "second wait"))
	clock.advance(24 * time.Hour)
	assert.Equal(t, utc(2026, 12, 7, 8, 0), recv(t, ran, "second run"))

	assert.Equal(t, 24*time.Hour, recv(t, clock.asked, "third wait"))
	cancel()
	recv(t, done, "RunDaily to stop after cancel")
	assert.Empty(t, ran, "no run after cancel")
}

func TestRunDaily_EarlyTimerCannotRunTheSameDayTwice(t *testing.T) {
	// The wait ends a hair before 08:00 (clock reads 07:59:59.9). The next wait
	// must still target tomorrow's 08:00, not a second run today.
	clock := newFakeClock(utc(2026, 12, 5, 7, 0))
	ran := make(chan struct{}, 2)
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	go services.RunDaily(ctx, clock, 8, func(context.Context) { ran <- struct{}{} })

	assert.Equal(t, time.Hour, recv(t, clock.asked, "first wait"))
	clock.advance(time.Hour - 100*time.Millisecond)
	recv(t, ran, "run")
	wait := recv(t, clock.asked, "second wait")
	assert.InDelta(t, (24*time.Hour + 100*time.Millisecond).Seconds(), wait.Seconds(), 0.001)
}

func TestRunDaily_ALongPauseCatchesUpWithOneRunNotOnePerMissedDay(t *testing.T) {
	// The process is suspended from 07:00 on 5 Dec and wakes at 10:00 on 8 Dec,
	// three runs late. It runs once, then waits for 9 Dec 08:00 (22h away).
	clock := newFakeClock(utc(2026, 12, 5, 7, 0))
	ran := make(chan struct{}, 4)
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	go services.RunDaily(ctx, clock, 8, func(context.Context) { ran <- struct{}{} })

	assert.Equal(t, time.Hour, recv(t, clock.asked, "first wait"))
	clock.advance(75 * time.Hour)
	recv(t, ran, "catch-up run")
	assert.Equal(t, 22*time.Hour, recv(t, clock.asked, "wait after the catch-up"))
	assert.Empty(t, ran, "the missed days must not each run")
}

// readyClock's timer has always already fired, so a cancelled context and a
// ready timer are both ready at once.
type readyClock struct{ now time.Time }

func (c readyClock) Now() time.Time { return c.now }
func (c readyClock) After(time.Duration) <-chan time.Time {
	ch := make(chan time.Time, 1)
	ch <- c.now
	return ch
}

func TestRunDaily_DoesNotRunTheJobOnceTheContextIsDone(t *testing.T) {
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	calls := 0
	// select chooses at random between the two ready cases; many rounds make a
	// missing check fail every time.
	for i := 0; i < 200; i++ {
		services.RunDaily(ctx, readyClock{utc(2026, 12, 5, 7, 0)}, 8, func(context.Context) { calls++ })
	}
	assert.Zero(t, calls)
}
