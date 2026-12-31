package repositories

import (
	"context"
	"time"

	"github.com/CodeWarrior-debug/perspectize/backend/internal/core/domain"
)

// SourceDataRepository deletes stored source-API data (for example a YouTube
// video's view, like and comment counts) from content rows.
type SourceDataRepository interface {
	// ClearOlderThan removes target's stored data from every row fetched before
	// cutoff and returns how many rows changed. A row with no fetch stamp is aged
	// from its creation time. Only the counts go: the row and the rest of its
	// stored response stay, and updated_at is left alone, because a clear is not
	// a refresh. Rows already cleared are not touched, so a second call returns 0.
	// An unknown target is domain.ErrInvalidInput.
	ClearOlderThan(ctx context.Context, target domain.SourceDataTarget, cutoff time.Time) (int64, error)
}
