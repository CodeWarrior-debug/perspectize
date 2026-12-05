package resolvers

import (
	"context"
	"errors"
	"fmt"
	"log/slog"

	"github.com/CodeWarrior-debug/perspectize/backend/internal/adapters/auth"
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
