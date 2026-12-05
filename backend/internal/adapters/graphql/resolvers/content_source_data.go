package resolvers

import (
	"context"
	"errors"
	"fmt"
	"log/slog"

	"github.com/CodeWarrior-debug/perspectize/backend/internal/adapters/auth"
	"github.com/CodeWarrior-debug/perspectize/backend/internal/adapters/graphql/model"
	"github.com/CodeWarrior-debug/perspectize/backend/internal/core/domain"
)

// PurgeSourceData is the resolver for the purgeSourceData field.
func (r *mutationResolver) PurgeSourceData(ctx context.Context, target domain.SourceDataTarget, olderThanDays int) (int, error) {
	actor, err := auth.RequireAuth(ctx)
	if err != nil {
		return 0, err
	}
	if r.SourceData == nil {
		return 0, fmt.Errorf("source data purge is not configured")
	}
	n, err := r.SourceData.Purge(ctx, actor, target, olderThanDays)
	if err != nil {
		if errors.Is(err, domain.ErrForbidden) || errors.Is(err, domain.ErrInvalidInput) {
			return 0, err
		}
		slog.Error("purge source data failed", "target", target, "error", err)
		return 0, fmt.Errorf("failed to purge source data")
	}
	return int(n), nil
}

// RunSourceDataSweep is the resolver for the runSourceDataSweep field.
func (r *mutationResolver) RunSourceDataSweep(ctx context.Context) (*model.SourceDataSweepResult, error) {
	actor, err := auth.RequireAuth(ctx)
	if err != nil {
		return nil, err
	}
	if r.SourceData == nil {
		return nil, fmt.Errorf("source data sweep is not configured")
	}
	// The service logs and records a failed sweep itself, so this only decides
	// what the caller is told.
	res, err := r.SourceData.RunSweep(ctx, actor)
	if err != nil {
		if errors.Is(err, domain.ErrForbidden) {
			return nil, err
		}
		return nil, fmt.Errorf("failed to run source data sweep")
	}
	return &model.SourceDataSweepResult{RowsCleared: int(res.RowsCleared), MaxAgeDays: res.MaxAgeDays}, nil
}
