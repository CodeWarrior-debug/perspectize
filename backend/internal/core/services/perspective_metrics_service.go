package services

import (
	"context"
	"fmt"

	"github.com/CodeWarrior-debug/perspectize/backend/internal/core/domain"
	"github.com/CodeWarrior-debug/perspectize/backend/internal/core/ports/repositories"
	portservices "github.com/CodeWarrior-debug/perspectize/backend/internal/core/ports/services"
)

// PerspectiveMetricsService validates and orchestrates content metrics queries.
type PerspectiveMetricsService struct {
	repo repositories.PerspectiveMetricsRepository
}

var _ portservices.PerspectiveMetricsService = (*PerspectiveMetricsService)(nil)

// NewPerspectiveMetricsService creates a new PerspectiveMetricsService.
func NewPerspectiveMetricsService(repo repositories.PerspectiveMetricsRepository) *PerspectiveMetricsService {
	return &PerspectiveMetricsService{repo: repo}
}

// ContentMetrics validates params against the metric registry and policy caps,
// enforces scope rules, pins LowSampleBelow, and delegates to the repository.
func (s *PerspectiveMetricsService) ContentMetrics(ctx context.Context, params domain.ContentMetricsParams) (*domain.ContentMetricsPage, error) {
	if params.Scope == "" {
		params.Scope = domain.ContentMetricsScopeEveryone
	}
	if params.First == nil && params.Last == nil {
		limit := domain.DefaultContentMetricsLimit
		params.First = &limit
	}
	if err := params.Validate(); err != nil {
		return nil, err
	}

	params.LowSampleBelow = domain.LowSampleThreshold

	if params.Scope == domain.ContentMetricsScopeMine && params.ViewerID == nil {
		var total *int
		if params.IncludeTotalCount {
			zero := 0
			total = &zero
		}
		return &domain.ContentMetricsPage{
			Items:      []*domain.ContentMetricsRow{},
			TotalCount: total,
			Scope:      params.Scope,
		}, nil
	}

	page, err := s.repo.ContentMetrics(ctx, params)
	if err != nil {
		return nil, fmt.Errorf("failed to get content metrics: %w", err)
	}
	return page, nil
}
