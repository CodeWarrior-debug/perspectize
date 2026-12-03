package dataloader

import (
	"context"

	"github.com/CodeWarrior-debug/perspectize/backend/internal/core/domain"
	portservices "github.com/CodeWarrior-debug/perspectize/backend/internal/core/ports/services"
)

// OwnedTodosKey identifies one content row's todos as held by one user. UserID
// 0 is a signed-out caller, whose key always resolves to no todos.
type OwnedTodosKey struct {
	UserID    int
	ContentID int
}

// ownedTodosBatcher resolves many (owner, content) keys with one service call per
// distinct owner in the batch. A request normally has one owner, so this is
// one call.
type ownedTodosBatcher struct {
	service portservices.UserTodoService
}

// byKey answers every requested key, with an empty slice where the owner has no
// todos, so the mapped loader never reports a missing key as not-found. A todo
// is kept under its key only when its owner matches the key's owner.
func (b *ownedTodosBatcher) byKey(ctx context.Context, keys []OwnedTodosKey) (map[OwnedTodosKey][]*domain.UserTodo, error) {
	out := make(map[OwnedTodosKey][]*domain.UserTodo, len(keys))
	byUser := make(map[int][]int)
	for _, k := range keys {
		out[k] = []*domain.UserTodo{}
		if k.UserID > 0 {
			byUser[k.UserID] = append(byUser[k.UserID], k.ContentID)
		}
	}
	for userID, contentIDs := range byUser {
		todos, err := b.service.ListOwnedByContentIDs(ctx, userID, contentIDs)
		if err != nil {
			return nil, err
		}
		for _, t := range todos {
			if t == nil || t.ContentID == nil || t.UserID != userID {
				continue
			}
			key := OwnedTodosKey{UserID: userID, ContentID: *t.ContentID}
			out[key] = append(out[key], t)
		}
	}
	return out, nil
}
