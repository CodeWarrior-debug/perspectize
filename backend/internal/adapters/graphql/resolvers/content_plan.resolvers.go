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
	"log/slog"
	"strconv"

	"github.com/CodeWarrior-debug/perspectize/backend/internal/adapters/graphql/dataloader"
	"github.com/CodeWarrior-debug/perspectize/backend/internal/adapters/graphql/model"
	"github.com/CodeWarrior-debug/perspectize/backend/internal/core/domain"
)

// MyTodos is the resolver for the myTodos field: the viewer's own todos on this
// row, in every status and privacy. It is null for a signed-out caller and an
// empty list when the viewer holds nothing on the row. A lookup failure is
// returned to the client; a silently empty list would read as "not on my plan".
func (r *contentResolver) MyTodos(ctx context.Context, obj *model.Content) ([]*model.UserTodo, error) {
	viewer := callerID(ctx)
	if viewer == 0 {
		return nil, nil
	}
	contentID, err := strconv.Atoi(obj.ID)
	if err != nil {
		slog.Error("resolving my todos: invalid content ID", "id", obj.ID, "error", err)
		return nil, nil
	}

	todos, err := r.ownedTodosByKey(ctx, dataloader.OwnedTodosKey{UserID: viewer, ContentID: contentID})
	if err != nil {
		slog.Error("resolving my todos failed", "contentID", contentID, "error", err)
		return nil, err
	}
	return userTodosToModel(todos), nil
}

// ownedTodosByKey resolves one row's todos for one owner through the
// per-request loader. Without the middleware it falls back to one service call
// for that row.
func (r *Resolver) ownedTodosByKey(ctx context.Context, key dataloader.OwnedTodosKey) ([]*domain.UserTodo, error) {
	if l := dataloader.For(ctx); l != nil {
		return l.OwnedTodosByContent.Load(ctx, key)
	}
	todos, err := r.UserTodoService.ListOwnedByContentIDs(ctx, key.UserID, []int{key.ContentID})
	if err != nil {
		return nil, err
	}
	out := []*domain.UserTodo{}
	for _, t := range todos {
		if t != nil && t.ContentID != nil && *t.ContentID == key.ContentID && t.UserID == key.UserID {
			out = append(out, t)
		}
	}
	return out, nil
}
