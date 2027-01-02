package postgres

import (
	"context"
	"fmt"
	"strings"

	"github.com/CodeWarrior-debug/perspectize/backend/internal/core/domain"
)

// RecordOutcome stores the result of importing one row.
func (r *GormImportJobRepository) RecordOutcome(ctx context.Context, itemID int, status domain.ImportItemStatus, errMsg *string, contentID *int) error {
	values := map[string]any{
		"import_status": strings.ToLower(string(status)),
		"import_error":  errMsg,
	}
	if contentID != nil {
		values["content_id"] = *contentID
	}
	if status == domain.ImportItemStatusImported || status == domain.ImportItemStatusSkipped {
		values["imported_at"] = r.now().UTC()
	}
	if err := r.db.WithContext(ctx).Model(&ImportItemModel{}).Where("id = ?", itemID).Updates(values).Error; err != nil {
		return fmt.Errorf("failed to record import outcome: %w", err)
	}
	return nil
}
