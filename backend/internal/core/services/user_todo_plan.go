package services

import (
	"context"
	"fmt"

	"github.com/CodeWarrior-debug/perspectize/backend/internal/core/domain"
)

// ListOwnedByContentIDs returns every todo ownerID holds on the given content
// rows, in one repository query. A signed-out caller (ownerID <= 0) and empty
// input return nothing without touching the repository.
//
// This is the owner's own plan state, so it applies no public-or-owner read
// rule: the owner sees every row they hold, PRIVATE ones included. The caller
// must pass the authenticated user's id, never a client-supplied one.
//
// Kept in its own file: user_todo_service.go is at its size ceiling.
func (s *UserTodoService) ListOwnedByContentIDs(ctx context.Context, ownerID int, contentIDs []int) ([]*domain.UserTodo, error) {
	if ownerID <= 0 {
		return []*domain.UserTodo{}, nil
	}
	valid := positiveIDs(contentIDs)
	if len(valid) == 0 {
		return []*domain.UserTodo{}, nil
	}

	todos, err := s.todos.ListOwnedByContentIDs(ctx, ownerID, valid)
	if err != nil {
		return nil, fmt.Errorf("failed to list owned user todos: %w", err)
	}
	return todos, nil
}
