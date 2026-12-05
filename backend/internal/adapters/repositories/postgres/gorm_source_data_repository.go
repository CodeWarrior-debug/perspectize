package postgres

import (
	"context"
	"fmt"
	"time"

	"github.com/CodeWarrior-debug/perspectize/backend/internal/core/domain"
	"github.com/CodeWarrior-debug/perspectize/backend/internal/core/ports/repositories"
	"gorm.io/gorm"
)

// GormSourceDataRepository clears stored source-API data from content rows.
type GormSourceDataRepository struct {
	db *gorm.DB
}

var _ repositories.SourceDataRepository = (*GormSourceDataRepository)(nil)

// NewGormSourceDataRepository creates a source-data repository.
func NewGormSourceDataRepository(db *gorm.DB) *GormSourceDataRepository {
	return &GormSourceDataRepository{db: db}
}

// clearSourceDataSQL holds one statement per target. content_type is stored
// lowercase, and an empty type is a legacy row from before it was filled in. Each
// statement:
//   - deletes only the counts (#- removes the path from the stored JSON; the rest
//     of the response stays) and leaves updated_at alone;
//   - skips rows whose counts are already gone (#> returns NULL for a missing
//     path), so a repeat run changes nothing and the row count means rows cleared;
//   - ages a row from the fetch stamp the app writes into the response. NULLIF
//     treats an empty stamp as missing (casting an empty string would abort the statement), and
//     COALESCE then falls back to created_at. Created_at is never later than the
//     real fetch, so a row can only expire early, never late.
var clearSourceDataSQL = map[domain.SourceDataTarget]string{
	domain.SourceDataTargetYouTubeStatistics: `
		UPDATE content
		SET response = response #- '{items,0,statistics}'
		WHERE content_type IN ('youtube_video', '')
		  AND response #> '{items,0,statistics}' IS NOT NULL
		  AND COALESCE(NULLIF(response->>'perspectizeFetchedAt', '')::timestamptz, created_at) < ?`,
}

// ClearOlderThan implements repositories.SourceDataRepository with one UPDATE
// however many rows qualify.
func (r *GormSourceDataRepository) ClearOlderThan(ctx context.Context, target domain.SourceDataTarget, cutoff time.Time) (int64, error) {
	stmt, ok := clearSourceDataSQL[target]
	if !ok {
		return 0, fmt.Errorf("%w: unknown source data target %q", domain.ErrInvalidInput, target)
	}
	res := r.db.WithContext(ctx).Exec(stmt, cutoff)
	if res.Error != nil {
		return 0, fmt.Errorf("purge source data: %w", res.Error)
	}
	return res.RowsAffected, nil
}
