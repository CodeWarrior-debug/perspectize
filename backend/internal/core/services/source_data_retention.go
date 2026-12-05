package services

import (
	"context"
	"fmt"
	"log/slog"
	"time"

	"github.com/CodeWarrior-debug/perspectize/backend/internal/core/domain"
	"github.com/CodeWarrior-debug/perspectize/backend/internal/core/ports/repositories"
)

// SourceDataRetention deletes stored source-API counts once they are older
// than a chosen number of days. Only the counts go: the row, its title,
// description and the people's perspectives stay, and a refresh restores the
// numbers. The scheduled sweep and the admin purgeSourceData mutation both call
// Purge, so there is one code path to trust.
type SourceDataRetention struct {
	repo repositories.SourceDataRepository
	now  func() time.Time
}

// NewSourceDataRetention builds the service.
func NewSourceDataRetention(repo repositories.SourceDataRepository) *SourceDataRetention {
	return &SourceDataRetention{repo: repo, now: time.Now}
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

// purge validates the arguments and runs the clearing statement; the scheduled
// sweep calls it directly because it has no actor.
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

// Run purges every target at the configured retention age immediately, then on
// every interval tick until ctx is done. A non-positive interval disables it.
func (s *SourceDataRetention) Run(ctx context.Context, maxAgeDays int, interval time.Duration) {
	if interval <= 0 || maxAgeDays < 1 {
		return
	}
	t := time.NewTicker(interval)
	defer t.Stop()
	for {
		for _, target := range []domain.SourceDataTarget{domain.SourceDataTargetYouTubeStatistics} {
			if n, err := s.purge(ctx, target, maxAgeDays); err != nil {
				slog.Error("source data sweep failed", "target", target, "error", err)
			} else if n > 0 {
				slog.Info("source data sweep cleared counts", "target", target, "rows", n, "older_than_days", maxAgeDays)
			}
		}
		select {
		case <-ctx.Done():
			return
		case <-t.C:
		}
	}
}
