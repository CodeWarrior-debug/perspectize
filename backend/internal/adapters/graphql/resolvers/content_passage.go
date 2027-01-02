package resolvers

import (
	"context"
	"errors"
	"fmt"
	"log/slog"

	"github.com/CodeWarrior-debug/perspectize/backend/internal/adapters/auth"
	"github.com/CodeWarrior-debug/perspectize/backend/internal/adapters/graphql/model"
	"github.com/CodeWarrior-debug/perspectize/backend/internal/core/domain"
)

// SetPassageDisplayTitle is the resolver for the setPassageDisplayTitle field.
func (r *mutationResolver) SetPassageDisplayTitle(ctx context.Context, input model.SetPassageDisplayTitleInput) (*model.Content, error) {
	authUser, err := auth.RequireAuth(ctx)
	if err != nil {
		return nil, fmt.Errorf("access denied: authentication required")
	}
	content, err := r.ContentService.SetPassageDisplayTitle(ctx, input.ContentID, input.Title, authUser.ID)
	if err != nil {
		return nil, passageTitleError(err)
	}
	return domainToModel(content), nil
}

// ClearPassageDisplayTitle is the resolver for the clearPassageDisplayTitle field.
// Admin-only: clearing reopens the first-write-wins title to anyone.
func (r *mutationResolver) ClearPassageDisplayTitle(ctx context.Context, contentID int) (*model.Content, error) {
	authUser, err := auth.RequireAuth(ctx)
	if err != nil {
		return nil, fmt.Errorf("access denied: authentication required")
	}
	if authUser.Role != domain.UserRoleAdmin {
		return nil, fmt.Errorf("access denied: admin only")
	}

	content, err := r.ContentService.ClearPassageDisplayTitle(ctx, contentID, authUser)
	if err != nil {
		return nil, passageTitleError(err)
	}
	return domainToModel(content), nil
}

// passageTitleError maps title-mutation service errors to client-safe messages.
func passageTitleError(err error) error {
	if errors.Is(err, domain.ErrNotFound) {
		return fmt.Errorf("content not found")
	}
	if errors.Is(err, domain.ErrInvalidInput) {
		return fmt.Errorf("%w", err)
	}
	slog.Error("passage display title mutation failed", "error", err)
	return fmt.Errorf("failed to update passage title")
}
