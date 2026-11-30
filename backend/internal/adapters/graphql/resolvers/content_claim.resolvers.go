package resolvers

// Claim resolvers: the create, edit and delete mutations, and the claim-only
// Content fields (relatedContent, isLocked). The field mapping lives in
// content_claim_fields.go.

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"strconv"

	"github.com/99designs/gqlgen/graphql"
	"github.com/vektah/gqlparser/v2/ast"

	"github.com/CodeWarrior-debug/perspectize/backend/internal/adapters/auth"
	"github.com/CodeWarrior-debug/perspectize/backend/internal/adapters/graphql/model"
	"github.com/CodeWarrior-debug/perspectize/backend/internal/core/domain"
	portservices "github.com/CodeWarrior-debug/perspectize/backend/internal/core/ports/services"
	"github.com/vektah/gqlparser/v2/gqlerror"
)

// Copy shown to the client when an edit or delete is refused for a locked claim.
const (
	claimLockedMessage    = "Others have built on this claim, so it can't be edited for now."
	claimHasOthersMessage = "Others have built on this claim, so it can't be deleted. Keep it as anonymous instead."
)

// CreateClaim is the resolver for the createClaim field.
func (r *mutationResolver) CreateClaim(ctx context.Context, input model.CreateClaimInput) (*model.Content, error) {
	// Identity comes from the session; a client-supplied userID only has to match it.
	authUser, err := auth.RequireAuth(ctx)
	if err != nil {
		return nil, fmt.Errorf("access denied: authentication required")
	}
	if input.UserID != 0 && input.UserID != authUser.ID {
		return nil, fmt.Errorf("access denied: cannot create content for another user")
	}

	content, err := r.ContentService.CreateClaim(ctx, modelToCreateClaimInput(authUser.ID, input))
	if err != nil {
		// The message already starts with "invalid input:", so it passes through unchanged.
		if errors.Is(err, domain.ErrInvalidInput) {
			return nil, err
		}
		if errors.Is(err, domain.ErrNotFound) {
			return nil, fmt.Errorf("parent content not found")
		}
		slog.Error("creating claim failed",
			"error", err,
			"userID", authUser.ID,
			"parentContentID", input.ParentContentID,
		)
		return nil, fmt.Errorf("failed to create claim")
	}

	return domainToModel(content), nil
}

// UpdateClaim is the resolver for the updateClaim field.
func (r *mutationResolver) UpdateClaim(ctx context.Context, id string, input model.UpdateClaimInput) (*model.Content, error) {
	authUser, err := auth.RequireAuth(ctx)
	if err != nil {
		return nil, fmt.Errorf("access denied: authentication required")
	}
	intID, err := strconv.Atoi(id)
	if err != nil {
		return nil, fmt.Errorf("invalid content ID: %s", id)
	}

	content, err := r.ContentService.UpdateClaim(ctx, modelToUpdateClaimInput(authUser.ID, intID, input))
	if err != nil {
		if errors.Is(err, domain.ErrClaimHasOthers) {
			return nil, &gqlerror.Error{
				Message:    claimLockedMessage,
				Extensions: map[string]any{"code": "CLAIM_LOCKED"},
			}
		}
		if errors.Is(err, domain.ErrInvalidInput) {
			return nil, err
		}
		if errors.Is(err, domain.ErrNotFound) {
			return nil, fmt.Errorf("content not found")
		}
		slog.Error("updating claim failed",
			"error", err,
			"userID", authUser.ID,
			"contentID", intID,
		)
		return nil, fmt.Errorf("failed to update claim")
	}

	return domainToModel(content), nil
}

// DeleteClaim is the resolver for the deleteClaim field.
func (r *mutationResolver) DeleteClaim(ctx context.Context, id string, keepAnonymous *bool) (bool, error) {
	authUser, err := auth.RequireAuth(ctx)
	if err != nil {
		return false, fmt.Errorf("access denied: authentication required")
	}
	intID, err := strconv.Atoi(id)
	if err != nil {
		return false, fmt.Errorf("invalid content ID: %s", id)
	}

	err = r.ContentService.DeleteClaim(ctx, portservices.DeleteClaimInput{
		ContentID:     intID,
		ActorUserID:   authUser.ID,
		KeepAnonymous: keepAnonymous != nil && *keepAnonymous,
	})
	if err != nil {
		if errors.Is(err, domain.ErrClaimHasOthers) {
			return false, &gqlerror.Error{
				Message:    claimHasOthersMessage,
				Extensions: map[string]any{"code": "CLAIM_HAS_OTHERS"},
			}
		}
		if errors.Is(err, domain.ErrNotFound) {
			return false, fmt.Errorf("content not found")
		}
		slog.Error("deleting claim failed",
			"error", err,
			"userID", authUser.ID,
			"contentID", intID,
		)
		return false, fmt.Errorf("failed to delete claim")
	}
	return true, nil
}

// RelatedContent is the resolver for the relatedContent field. Claim only: the
// items the viewer can read, in stored order. Missing items and other users'
// private items are left out, so they are not revealed.
func (r *contentResolver) RelatedContent(ctx context.Context, obj *model.Content) ([]*model.Content, error) {
	if obj.ContentType != string(domain.ContentTypeClaim) {
		return nil, nil
	}
	// relatedContent is a list and each item can reach another one, so nesting
	// multiplies the work by the list size per level. Refuse it before loading.
	if fc := graphql.GetFieldContext(ctx); fc != nil && relatedContentNests(fc.Field.Selections) {
		return nil, fmt.Errorf("%s", nestedRelatedMessage)
	}
	out := []*model.Content{}
	if len(obj.RelatedContentIDs) == 0 {
		return out, nil
	}
	items, err := r.relatedContentItems(ctx, obj.RelatedContentIDs)
	if err != nil {
		slog.Error("resolving related content failed", "contentID", obj.ID, "error", err)
		return nil, fmt.Errorf("failed to load related content")
	}
	for _, item := range items {
		if canViewContent(ctx, item.Privacy, item.AddedByUserID) {
			out = append(out, domainToModel(item))
		}
	}
	return out, nil
}

// nestedRelatedMessage is the client message for a relatedContent selected inside another one.
const nestedRelatedMessage = "relatedContent cannot be nested inside relatedContent"

// relatedContentNests reports whether a relatedContent field's selection set
// selects relatedContent again at any depth, directly, through an intermediate
// field such as parentContent, or inside a fragment. It reads the real field
// name, so an alias doesn't hide it. gqlgen's field-context chain can't answer
// this: a list's children are marshalled under the parent object, not the list field.
func relatedContentNests(set ast.SelectionSet) bool {
	for _, sel := range set {
		switch s := sel.(type) {
		case *ast.Field:
			if s.Name == "relatedContent" || relatedContentNests(s.SelectionSet) {
				return true
			}
		case *ast.InlineFragment:
			if relatedContentNests(s.SelectionSet) {
				return true
			}
		case *ast.FragmentSpread:
			if s.Definition != nil && relatedContentNests(s.Definition.SelectionSet) {
				return true
			}
		}
	}
	return false
}

// IsLocked is the resolver for the isLocked field. Claim only, and only for its
// owner: anyone else gets null without the dependency check running, so the
// field cannot reveal that someone has built on the claim.
func (r *contentResolver) IsLocked(ctx context.Context, obj *model.Content) (*bool, error) {
	if obj.ContentType != string(domain.ContentTypeClaim) {
		return nil, nil
	}
	viewer, ok := auth.ForContext(ctx)
	if !ok || strconv.Itoa(viewer.ID) != obj.AddedByUserID {
		return nil, nil
	}
	id, err := strconv.Atoi(obj.ID)
	if err != nil {
		return nil, fmt.Errorf("invalid content ID: %s", obj.ID)
	}
	locked, err := r.claimLocked(ctx, id)
	if err != nil {
		slog.Error("checking claim lock failed", "contentID", obj.ID, "error", err)
		return nil, fmt.Errorf("failed to check claim lock")
	}
	return &locked, nil
}
