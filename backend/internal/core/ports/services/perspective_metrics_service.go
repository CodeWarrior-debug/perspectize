package services

import (
	"context"

	"github.com/CodeWarrior-debug/perspectize/backend/internal/core/domain"
)

// PerspectiveMetricsService defines the contract for content perspective metrics
// business logic and validation.
type PerspectiveMetricsService interface {
	ContentMetrics(ctx context.Context, params domain.ContentMetricsParams) (*domain.ContentMetricsPage, error)
}
