package services

import (
	"context"

	"github.com/CodeWarrior-debug/perspectize/backend/internal/core/domain"
)

// SourceDataPurger deletes stored source counts that are past their retention.
type SourceDataPurger interface {
	// Purge is admin only (domain.ErrForbidden otherwise). It clears target data
	// fetched more than olderThanDays days ago and returns how many rows were
	// cleared.
	Purge(ctx context.Context, actor *domain.AuthenticatedUser, target domain.SourceDataTarget, olderThanDays int) (int64, error)

	// RunSweep is admin only (domain.ErrForbidden otherwise). It runs exactly the
	// sweep the daily schedule runs, at the configured retention window.
	RunSweep(ctx context.Context, actor *domain.AuthenticatedUser) (domain.SourceDataSweepResult, error)
}
