package postgres

import (
	"context"
	"fmt"

	"gorm.io/gorm"
)

// GormMessageRetentionRepository prunes old messages for the retention sweep.
type GormMessageRetentionRepository struct {
	db *gorm.DB
}

// NewGormMessageRetentionRepository creates a GormMessageRetentionRepository.
func NewGormMessageRetentionRepository(db *gorm.DB) *GormMessageRetentionRepository {
	return &GormMessageRetentionRepository{db: db}
}

// PruneToNewest deletes all but the newest keep messages in each thread. It
// is a single statement; the caller decides whether retention is enabled.
func (r *GormMessageRetentionRepository) PruneToNewest(ctx context.Context, keep int) (int64, error) {
	res := r.db.WithContext(ctx).Exec(`
		DELETE FROM messages m
		USING (SELECT thread_id, MAX(seq) AS mx FROM messages GROUP BY thread_id) t
		WHERE m.thread_id = t.thread_id
		  AND m.seq <= t.mx - ?`, keep)
	if res.Error != nil {
		return 0, fmt.Errorf("retention sweep: %w", res.Error)
	}
	return res.RowsAffected, nil
}
