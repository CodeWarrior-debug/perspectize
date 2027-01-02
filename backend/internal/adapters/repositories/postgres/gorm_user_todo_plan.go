package postgres

import (
	"context"
	"fmt"

	"github.com/CodeWarrior-debug/perspectize/backend/internal/core/domain"
)

// ListOwnedByContentIDs returns every todo ownerID holds on the given content
// rows, in one statement: WHERE user_id = ? AND content_id = ANY(...). The
// owner predicate is the only read rule, because an owner reads their own
// PRIVATE rows too. Rows are ordered by content, creation time and id, so each
// content row lists its todos in a stable order.
//
// Kept in its own file: gorm_user_todo_repository.go is at its size ceiling.
func (r *GormUserTodoRepository) ListOwnedByContentIDs(ctx context.Context, ownerID int, contentIDs []int) ([]*domain.UserTodo, error) {
	if ownerID <= 0 || len(contentIDs) == 0 {
		return []*domain.UserTodo{}, nil
	}

	var models []UserTodoModel
	err := r.db.WithContext(ctx).
		Where("user_id = ? AND content_id = ANY(CAST(? AS bigint[]))", ownerID, intsToArray(contentIDs)).
		Order("content_id, created_at, id").
		Find(&models).Error
	if err != nil {
		return nil, fmt.Errorf("failed to list owned user todos by content ids: %w", err)
	}

	todos := make([]*domain.UserTodo, 0, len(models))
	for i := range models {
		todos = append(todos, userTodoModelToDomain(&models[i]))
	}
	return todos, nil
}
