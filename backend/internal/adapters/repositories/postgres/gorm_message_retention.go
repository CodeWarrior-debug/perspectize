package postgres

import (
	"context"
	"fmt"

	"github.com/CodeWarrior-debug/perspectize/backend/internal/core/ports/repositories"
)

// Compile-time interface check
var _ repositories.MessageRetentionPruner = (*GormMessageRepository)(nil)

// PruneToNewest deletes all but the newest maxPerThread messages in each thread,
// in one statement. Surviving rows keep their seq values. A non-positive bound
// is refused here as well as by callers: with maxPerThread = 0 the predicate
// would match every row, so it must never reach the database.
func (r *GormMessageRepository) PruneToNewest(ctx context.Context, maxPerThread int) (int64, error) {
	if maxPerThread <= 0 {
		return 0, nil
	}
	res := r.db.WithContext(ctx).Exec(`
		DELETE FROM messages m
		USING (SELECT thread_id, MAX(seq) AS mx FROM messages GROUP BY thread_id) t
		WHERE m.thread_id = t.thread_id
		  AND m.seq <= t.mx - ?`, maxPerThread)
	if res.Error != nil {
		return 0, fmt.Errorf("retention sweep: %w", res.Error)
	}
	return res.RowsAffected, nil
}
