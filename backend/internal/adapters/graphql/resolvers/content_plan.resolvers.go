package resolvers

// Plan state on content rows. Split out of the gqlgen-generated
// schema.resolvers.go, and kept out of content.resolvers.go, which is at its
// size ceiling; see resolver.go.
//
// Identity: the owner is always the authenticated caller (callerID), never a
// client-supplied id. The batch read and the owner predicate live in
// UserTodoService and the owner-scoped SQL under it.

import (
	"context"
	"fmt"
	"log/slog"

	"github.com/CodeWarrior-debug/perspectize/backend/internal/adapters/graphql/model"
	"github.com/CodeWarrior-debug/perspectize/backend/internal/core/domain"
)

// maxMyTodosContentIDs caps one myTodosByContent call. The Library requests one
// id per loaded row, so a page never reaches it; a larger request is rejected
// rather than truncated, because a silently dropped row would read as "not on
// my plan".
const maxMyTodosContentIDs = 200

// MyTodosByContent is the resolver for the myTodosByContent query: the caller's
// own todos on the given content rows, in every status and privacy. Signed out
// returns an empty list. The service drops duplicate and non-positive ids and
// issues one statement for the whole batch.
func (r *queryResolver) MyTodosByContent(ctx context.Context, contentIds []int) ([]*model.UserTodo, error) {
	if len(contentIds) > maxMyTodosContentIDs {
		return nil, fmt.Errorf("myTodosByContent accepts at most %d content ids, got %d: %w",
			maxMyTodosContentIDs, len(contentIds), domain.ErrInvalidInput)
	}
	todos, err := r.UserTodoService.ListOwnedByContentIDs(ctx, callerID(ctx), contentIds)
	if err != nil {
		slog.Error("resolving my todos by content failed", "count", len(contentIds), "error", err)
		return nil, err
	}
	out := userTodosToModel(todos)
	if out == nil {
		out = []*model.UserTodo{}
	}
	return out, nil
}
