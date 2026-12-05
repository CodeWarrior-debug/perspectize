package services

import (
	"context"
	"fmt"
	"log/slog"
	"time"

	"github.com/CodeWarrior-debug/perspectize/backend/internal/core/domain"
	"github.com/CodeWarrior-debug/perspectize/backend/internal/core/ports/repositories"
)

// SweepTrigger says what started a sweep. It labels the sweep's metrics, so the
// values are fixed constants, never request input.
type SweepTrigger string

const (
	// SweepTriggerSchedule is the daily run.
	SweepTriggerSchedule SweepTrigger = "schedule"
	// SweepTriggerManual is an admin running the sweep by hand.
	SweepTriggerManual SweepTrigger = "manual"
)

// SweepRecorder receives the outcome of every sweep so it can be graphed and
// alerted on. It uses plain types so the telemetry package can implement it
// without importing this one.
type SweepRecorder interface {
	RecordSweep(trigger string, ok bool, rowsCleared int64, at time.Time)
}

// sweepTargets are the kinds of stored source data the sweep clears.
var sweepTargets = []domain.SourceDataTarget{domain.SourceDataTargetYouTubeStatistics}

// SourceDataRetention deletes stored source-API counts once they are older
// than the retention window. Only the counts go: the row, its title,
// description and the people's perspectives stay, and a refresh restores the
// numbers. The daily schedule and the admin runSourceDataSweep mutation both
// call Sweep, so there is one code path to trust.
type SourceDataRetention struct {
	repo     repositories.SourceDataRepository
	now      func() time.Time
	recorder SweepRecorder
}

// NewSourceDataRetention builds the service. recorder may be nil, in which
// case sweeps are logged but not recorded as metrics.
func NewSourceDataRetention(repo repositories.SourceDataRepository, recorder SweepRecorder) *SourceDataRetention {
	return &SourceDataRetention{repo: repo, now: time.Now, recorder: recorder}
}

// Purge is the admin-triggered entry point: it refuses anyone who is not an
// admin, then clears target data fetched more than olderThanDays days ago and
// returns the number of rows changed.
func (s *SourceDataRetention) Purge(ctx context.Context, actor *domain.AuthenticatedUser, target domain.SourceDataTarget, olderThanDays int) (int64, error) {
	if !isAdmin(actor) {
		return 0, domain.ErrForbidden
	}
	return s.purge(ctx, target, olderThanDays)
}

// purge validates the arguments and runs the clearing statement; the sweep
// calls it directly because the schedule has no actor.
func (s *SourceDataRetention) purge(ctx context.Context, target domain.SourceDataTarget, olderThanDays int) (int64, error) {
	if !target.IsValid() {
		return 0, fmt.Errorf("%w: unknown source data target %q", domain.ErrInvalidInput, target)
	}
	if olderThanDays < 1 {
		return 0, fmt.Errorf("%w: olderThanDays must be at least 1", domain.ErrInvalidInput)
	}
	cutoff := s.now().Add(-time.Duration(olderThanDays) * 24 * time.Hour)
	return s.repo.ClearOlderThan(ctx, target, cutoff)
}

// Sweep clears every target's stored data older than the retention window
// (domain.SourceDataMaxAgeDays, the same value the read path hides by) and
// records the outcome. It is the one function the daily schedule and the
// runSourceDataSweep mutation both call. Safe to run at any time and any number
// of times: it only removes data the read path already hides.
func (s *SourceDataRetention) Sweep(ctx context.Context, trigger SweepTrigger) (domain.SourceDataSweepResult, error) {
	days := domain.SourceDataMaxAgeDays()
	res := domain.SourceDataSweepResult{MaxAgeDays: days}
	for _, target := range sweepTargets {
		n, err := s.purge(ctx, target, days)
		res.RowsCleared += n
		if err != nil {
			if ctx.Err() != nil {
				// A shutdown (deploy) or a dropped admin request cancelled the
				// statement; that is not a failed sweep and must not page. The
				// UPDATE is atomic, so nothing was half-cleared, and the stale-run
				// alert still covers a schedule that keeps not completing.
				slog.Warn("source data sweep interrupted",
					"trigger", trigger, "target", target, "max_age_days", days, "error", err)
				return res, err
			}
			slog.Error("source data sweep failed",
				"trigger", trigger, "target", target, "max_age_days", days, "error", err)
			s.record(trigger, false, res.RowsCleared)
			return res, err
		}
	}
	slog.Info("source data sweep finished",
		"trigger", trigger, "rows_cleared", res.RowsCleared, "max_age_days", days)
	s.record(trigger, true, res.RowsCleared)
	return res, nil
}

// RunSweep is the admin-triggered entry point to Sweep: it refuses anyone who
// is not an admin, then runs exactly what the daily schedule runs.
func (s *SourceDataRetention) RunSweep(ctx context.Context, actor *domain.AuthenticatedUser) (domain.SourceDataSweepResult, error) {
	if !isAdmin(actor) {
		return domain.SourceDataSweepResult{}, domain.ErrForbidden
	}
	return s.Sweep(ctx, SweepTriggerManual)
}

// RunSchedule sweeps once a day at hourUTC:00 UTC until ctx is done. A failed
// sweep is logged and recorded by Sweep; the next day's run still happens.
func (s *SourceDataRetention) RunSchedule(ctx context.Context, clock Clock, hourUTC int) {
	RunDaily(ctx, clock, hourUTC, func(ctx context.Context) {
		_, _ = s.Sweep(ctx, SweepTriggerSchedule)
	})
}

func (s *SourceDataRetention) record(trigger SweepTrigger, ok bool, rows int64) {
	if s.recorder != nil {
		s.recorder.RecordSweep(string(trigger), ok, rows, s.now())
	}
}
