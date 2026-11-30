package resolvers

// Claim field mapping: the claim-only keys in custom_fields become model fields
// on the way out, and the claim inputs map onto the service inputs on the way in.

import (
	"context"
	"encoding/json"
	"log/slog"

	"github.com/CodeWarrior-debug/perspectize/backend/internal/adapters/graphql/dataloader"
	"github.com/CodeWarrior-debug/perspectize/backend/internal/adapters/graphql/model"
	"github.com/CodeWarrior-debug/perspectize/backend/internal/core/domain"
	portservices "github.com/CodeWarrior-debug/perspectize/backend/internal/core/ports/services"
)

// claimModelFields parses a row's custom_fields for the model and moves the
// claim-only keys out of it: contextHtml and relatedContentIDs (claims only).
// A map emptied by that move is nil, which reads as null.
func claimModelFields(c *domain.Content) (map[string]any, *string, []int) {
	if len(c.CustomFields) == 0 {
		return nil, nil, nil
	}
	var custom map[string]any
	if err := json.Unmarshal(c.CustomFields, &custom); err != nil {
		slog.Warn("failed to parse content custom fields JSON", "contentID", c.ID, "error", err)
		return nil, nil, nil
	}

	var contextHTML *string
	var related []int
	if c.ContentType == domain.ContentTypeClaim {
		if raw, ok := custom[domain.ClaimContextKey].(string); ok && raw != "" {
			contextHTML = &raw
		}
		related = claimRelatedIDs(custom[domain.ClaimRelatedKey])
	}

	stripped := false
	for _, key := range []string{domain.ClaimContextKey, domain.ClaimRelatedKey} {
		if _, ok := custom[key]; ok {
			stripped = true
			delete(custom, key)
		}
	}
	if stripped && len(custom) == 0 {
		return nil, contextHTML, related
	}
	return custom, contextHTML, related
}

// claimRelatedIDs reads the stored related-item list. JSON numbers decode as
// float64; the order is the stored order.
func claimRelatedIDs(raw any) []int {
	items, _ := raw.([]any)
	ids := make([]int, 0, len(items))
	for _, item := range items {
		if n, ok := item.(float64); ok {
			ids = append(ids, int(n))
		}
	}
	return ids
}

// claimRelatedPtr passes a related-item list through. Nil keeps the stored links.
func claimRelatedPtr(ids []int) *[]int {
	if ids == nil {
		return nil
	}
	return &ids
}

// modelToCreateClaimInput maps a createClaim input onto the service input. The
// actor is the session user, already checked against the input's userID.
func modelToCreateClaimInput(actorID int, input model.CreateClaimInput) portservices.CreateClaimInput {
	return portservices.CreateClaimInput{
		Text:              input.Text,
		UserID:            actorID,
		ParentContentID:   input.ParentContentID,
		EffectiveDate:     input.EffectiveDate,
		EvaluateBy:        input.EvaluateBy,
		Privacy:           input.Privacy,
		ContextHTML:       input.ContextHTML,
		RelatedContentIDs: claimRelatedPtr(input.RelatedContentIDs),
	}
}

// modelToUpdateClaimInput maps an updateClaim input onto the service input.
// An omitted evaluateBy keeps the stored date; an explicit null sets ClearEvaluateBy.
func modelToUpdateClaimInput(actorID, contentID int, input model.UpdateClaimInput) portservices.UpdateClaimInput {
	evaluateBy, clearEvaluateBy := omittablePtr(input.EvaluateBy)
	return portservices.UpdateClaimInput{
		ContentID:         contentID,
		ActorUserID:       actorID,
		Text:              input.Text,
		EffectiveDate:     input.EffectiveDate,
		EvaluateBy:        evaluateBy,
		ClearEvaluateBy:   clearEvaluateBy,
		Privacy:           input.Privacy,
		ContextHTML:       input.ContextHTML,
		RelatedContentIDs: claimRelatedPtr(input.RelatedContentIDs),
	}
}

// relatedContentItems loads a claim's related items in one batch, in stored
// order. Missing items are skipped. Without the loader middleware it falls back
// to one service call and puts the rows back in stored order.
func (r *contentResolver) relatedContentItems(ctx context.Context, ids []int) ([]*domain.Content, error) {
	if l := dataloader.For(ctx); l != nil {
		// Queue every key before waiting on any, so they share one batch. LoadAll
		// would fail the whole field on one missing item.
		waits := make([]func() (*domain.Content, error), len(ids))
		for i, id := range ids {
			waits[i] = l.ContentByID.LoadThunk(ctx, id)
		}
		out := make([]*domain.Content, 0, len(ids))
		for _, wait := range waits {
			item, err := wait()
			if err != nil {
				if dataloader.IsNotFound(err) {
					continue
				}
				return nil, err
			}
			out = append(out, item)
		}
		return out, nil
	}
	rows, err := r.ContentService.GetByIDs(ctx, ids)
	if err != nil {
		return nil, err
	}
	byID := make(map[int]*domain.Content, len(rows))
	for _, row := range rows {
		if row != nil {
			byID[row.ID] = row
		}
	}
	out := make([]*domain.Content, 0, len(ids))
	for _, id := range ids {
		if row, ok := byID[id]; ok {
			out = append(out, row)
		}
	}
	return out, nil
}

// claimLocked reports whether others depend on a claim, through the per-request
// loader (one query for every claim in a response) or one service call.
func (r *Resolver) claimLocked(ctx context.Context, id int) (bool, error) {
	if l := dataloader.For(ctx); l != nil {
		return l.ClaimLockedByID.Load(ctx, id)
	}
	locked, err := r.ContentService.LockedClaimIDs(ctx, []int{id})
	if err != nil {
		return false, err
	}
	return locked[id], nil
}
