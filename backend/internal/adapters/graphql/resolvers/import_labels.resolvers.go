package resolvers

import (
	"context"
	"fmt"

	"github.com/CodeWarrior-debug/perspectize/backend/internal/adapters/auth"
	"github.com/CodeWarrior-debug/perspectize/backend/internal/adapters/graphql/model"
	"github.com/CodeWarrior-debug/perspectize/backend/internal/core/domain"
)

// SetImportItemLabels is the resolver for the setImportItemLabels field. Admin
// only (enforced in the service).
func (r *mutationResolver) SetImportItemLabels(ctx context.Context, input model.SetImportItemLabelsInput) (*model.SetImportItemLabelsResult, error) {
	svc, err := r.imports()
	if err != nil {
		return nil, err
	}
	actor, err := auth.RequireAuth(ctx)
	if err != nil {
		return nil, fmt.Errorf("access denied: authentication required")
	}
	items := make([]domain.ItemLabels, len(input.Items))
	for i, it := range input.Items {
		if it == nil {
			return nil, importError(fmt.Errorf("%w: entry %d is empty", domain.ErrInvalidInput, i+1))
		}
		items[i] = domain.ItemLabels{ExternalID: it.ExternalID, Labels: it.Labels}
	}
	result, err := svc.SetImportItemLabels(ctx, actor, input.SourceID, items)
	if err != nil {
		return nil, importError(err)
	}
	return &model.SetImportItemLabelsResult{
		ItemsUpdated:       result.ItemsUpdated,
		PagesUpdated:       result.PagesUpdated,
		UnknownExternalIds: stringsOrEmpty(result.UnknownExternalIDs),
	}, nil
}
