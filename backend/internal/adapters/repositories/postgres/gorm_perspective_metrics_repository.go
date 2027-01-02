package postgres

import (
	"context"
	"encoding/json"
	"fmt"

	"github.com/CodeWarrior-debug/perspectize/backend/internal/core/domain"
	"github.com/CodeWarrior-debug/perspectize/backend/internal/core/ports/repositories"
	"gorm.io/gorm"
)

// GormPerspectiveMetricsRepository implements PerspectiveMetricsRepository using GORM.
type GormPerspectiveMetricsRepository struct {
	db *gorm.DB
}

var _ repositories.PerspectiveMetricsRepository = (*GormPerspectiveMetricsRepository)(nil)

// NewGormPerspectiveMetricsRepository creates a new GORM perspective metrics repository.
func NewGormPerspectiveMetricsRepository(db *gorm.DB) *GormPerspectiveMetricsRepository {
	return &GormPerspectiveMetricsRepository{db: db}
}

type contentMetricsRowModel struct {
	ContentModel
	Contributors      int             `gorm:"column:contributors;->;-:migration"`
	Cells             json.RawMessage `gorm:"column:cells;->;-:migration"`
	SortValue         *float64        `gorm:"column:sort_value;->;-:migration"`
	MinePerspectiveID *int            `gorm:"column:mine_perspective_id;->;-:migration"`
	MinePrivacy       *string         `gorm:"column:mine_privacy;->;-:migration"`
}

type rawMetricAggregates struct {
	Count  int      `json:"count"`
	Avg    *float64 `json:"avg"`
	Median *float64 `json:"median"`
	Min    *float64 `json:"min"`
	Max    *float64 `json:"max"`
	StdDev *float64 `json:"stddev"`
}

type rawMetricCell struct {
	V    *float64             `json:"v"`
	N    int                  `json:"n"`
	Mine *float64             `json:"mine"`
	All  *rawMetricAggregates `json:"all"`
}

// ContentMetrics executes a single-statement CTE query returning paginated content
// items alongside requested metric cell aggregates and optional total count.
func (r *GormPerspectiveMetricsRepository) ContentMetrics(ctx context.Context, params domain.ContentMetricsParams) (*domain.ContentMetricsPage, error) {
	if err := params.Validate(); err != nil {
		return nil, fmt.Errorf("invalid content metrics params: %w", err)
	}
	window, err := domain.ResolvePage(params.First, params.Last, params.After, params.Before)
	if err != nil {
		return nil, fmt.Errorf("failed to resolve content metrics page: %w", err)
	}

	plan, err := buildContentMetricsPlan(params)
	if err != nil {
		return nil, fmt.Errorf("failed to build content metrics plan: %w", err)
	}
	innerExpr, err := buildContentMetricsInnerQuery(r.db, params, plan)
	if err != nil {
		return nil, fmt.Errorf("failed to build content metrics query: %w", err)
	}

	query := r.db.WithContext(ctx).Table("(?) AS m", innerExpr)
	if params.MinContributors > 0 {
		query = query.Where("m.contributors >= ?", params.MinContributors)
	}
	for i, cr := range params.ColumnRanges {
		col := fmt.Sprintf("m.r%d_val", i)
		if cr.Min != nil {
			query = query.Where(col+" >= ?", *cr.Min)
		}
		if cr.Max != nil {
			query = query.Where(col+" <= ?", *cr.Max)
		}
	}

	rules := contentMetricsSortRules(params.Sort)
	computedSelects := computedSortSelects(rules)

	countQuery := query.Session(&gorm.Session{})
	switch {
	case params.IncludeTotalCount:
		countExpr, err := subqueryExpr(countQuery.Session(&gorm.Session{}).Select("COUNT(*)"))
		if err != nil {
			return nil, fmt.Errorf("failed to build content metrics count query: %w", err)
		}
		query = query.Select("m.*"+computedSelects+", (?) AS total_count", countExpr)
	case computedSelects != "":
		query = query.Select("m.*" + computedSelects)
	}

	var models []contentMetricsRowModel
	cursor, err := listPage(query, rules, window, &models)
	if err != nil {
		return nil, fmt.Errorf("failed to list content metrics: %w", err)
	}

	var totalCountInt *int
	if params.IncludeTotalCount {
		var count int64
		switch {
		case len(models) > 0 && models[0].TotalCount != nil:
			count = *models[0].TotalCount
		case window.After != nil || window.Before != nil:
			if err := countQuery.Count(&count).Error; err != nil {
				return nil, fmt.Errorf("failed to count content metrics: %w", err)
			}
		}
		c := int(count)
		totalCountInt = &c
	}

	items := make([]*domain.ContentMetricsRow, len(models))
	for i := range models {
		row, err := mapContentMetricsRow(&models[i], params.LowSampleBelow)
		if err != nil {
			return nil, fmt.Errorf("failed to decode content metrics cells: %w", err)
		}
		items[i] = row
	}

	return &domain.ContentMetricsPage{
		Items:       items,
		HasNext:     cursor.HasNext,
		HasPrev:     cursor.HasPrev,
		StartCursor: cursor.StartCursor,
		EndCursor:   cursor.EndCursor,
		TotalCount:  totalCountInt,
		Scope:       plan.scope,
	}, nil
}

func mapContentMetricsRow(m *contentMetricsRowModel, lowSampleBelow int) (*domain.ContentMetricsRow, error) {
	var rawCells []rawMetricCell
	if len(m.Cells) > 0 {
		if err := json.Unmarshal(m.Cells, &rawCells); err != nil {
			return nil, fmt.Errorf("unmarshal cells: %w", err)
		}
	}
	cells := make([]domain.MetricCell, len(rawCells))
	for i, rc := range rawCells {
		cell := domain.MetricCell{
			Value:     rc.V,
			N:         rc.N,
			LowSample: rc.N < lowSampleBelow,
			Mine:      rc.Mine,
		}
		if rc.All != nil {
			cell.All = &domain.MetricAggregates{
				Count:  rc.All.Count,
				Avg:    rc.All.Avg,
				Median: rc.All.Median,
				Min:    rc.All.Min,
				Max:    rc.All.Max,
				StdDev: rc.All.StdDev,
			}
		}
		cells[i] = cell
	}

	var minePrivacy *domain.Privacy
	if m.MinePrivacy != nil {
		p := privacyFromDBValue(*m.MinePrivacy)
		minePrivacy = &p
	}

	return &domain.ContentMetricsRow{
		Content:           contentModelToDomain(&m.ContentModel),
		Contributors:      m.Contributors,
		Cells:             cells,
		MinePerspectiveID: m.MinePerspectiveID,
		MinePrivacy:       minePrivacy,
	}, nil
}
