package repositories

import (
	"context"

	"github.com/CodeWarrior-debug/perspectize/backend/internal/core/domain"
)

// PerspectiveMetricsRepository defines the contract for aggregated content
// perspective metrics queries.
type PerspectiveMetricsRepository interface {
	ContentMetrics(ctx context.Context, params domain.ContentMetricsParams) (*domain.ContentMetricsPage, error)
}
