package postgres

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"

	"gorm.io/gorm"
	"gorm.io/gorm/clause"

	"github.com/CodeWarrior-debug/perspectize/backend/internal/core/domain"
)

// claimDependencySQL returns the claims (of the bigint[] bound first) that a user
// other than the claim's owner depends on: a perspective or plan item on it, a
// child filed under it, a claim whose response.parentContentId or
// relatedContentIds points at it. The two placeholders after the array are the
// claim content type. One statement answers for any number of claims.
const claimDependencySQL = `SELECT c.id FROM content c
WHERE c.id = ANY(CAST(? AS bigint[])) AND c.content_type = ? AND (
  EXISTS (SELECT 1 FROM perspectives p WHERE p.content_id = c.id AND p.user_id <> c.added_by_user_id)
  OR EXISTS (SELECT 1 FROM user_todos t WHERE t.content_id = c.id AND t.user_id <> c.added_by_user_id)
  OR EXISTS (SELECT 1 FROM content k WHERE k.parent_content_id = c.id AND k.added_by_user_id <> c.added_by_user_id)
  OR EXISTS (SELECT 1 FROM content k WHERE k.content_type = ? AND k.added_by_user_id <> c.added_by_user_id
             AND (k.response @> jsonb_build_object('parentContentId', c.id)
                  OR k.custom_fields -> 'relatedContentIds' @> to_jsonb(c.id)))
)`

// CreateClaim inserts a claim. relatedIDs are stored as its relatedContentIds,
// at most MaxClaimRelatedItems. The parent in response.parentContentId is locked
// and checked like a related ID, but it is not stored as a related link. With no
// related IDs and no parent it is a plain insert. Otherwise it runs in one
// transaction: the linked rows are locked FOR KEY SHARE, so an edit of one of
// them waits for this insert to commit.
func (r *GormContentRepository) CreateClaim(ctx context.Context, claim *domain.Content, relatedIDs []int) (*domain.Content, error) {
	related := uniqueInts(relatedIDs)
	if len(related) > domain.MaxClaimRelatedItems {
		return nil, fmt.Errorf("%w: a claim can link at most %d items", domain.ErrInvalidInput, domain.MaxClaimRelatedItems)
	}
	parent, hasParent := claimParentID(claim.Response)
	if len(related) == 0 && !hasParent {
		return r.Create(ctx, claim)
	}
	linked := related
	if hasParent {
		linked = append(append([]int(nil), related...), parent)
	}
	var created *ContentModel
	err := r.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if err := lockReadableLinks(tx, linked, claim.AddedByUserID); err != nil {
			return err
		}
		model := contentDomainToModel(claim)
		if len(related) > 0 {
			fields, err := withRelatedLinks(claim.CustomFields, related)
			if err != nil {
				return err
			}
			model.CustomFields = fields
		}
		if err := tx.Create(model).Error; err != nil {
			return fmt.Errorf("failed to insert claim: %w", err)
		}
		created = model
		return nil
	})
	if err != nil {
		return nil, err
	}
	return contentModelToDomain(created), nil
}

// UpdateClaim rewrites an owned claim in one transaction. The row is locked
// FOR UPDATE, which waits for any dependency inserted by a transaction that is
// still open, so the dependency check that follows sees it. build runs on the
// locked row, and its error is returned unchanged.
func (r *GormContentRepository) UpdateClaim(ctx context.Context, id, ownerID int, build func(current *domain.Content) (domain.ClaimChange, error)) (*domain.Content, error) {
	var updated ContentModel
	err := r.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		current, err := lockOwnedClaim(tx, id, ownerID)
		if err != nil {
			return err
		}
		locked, err := claimsWithOthers(tx, []int{id})
		if err != nil {
			return err
		}
		if locked[id] {
			return domain.ErrClaimHasOthers
		}
		change, err := build(contentModelToDomain(current))
		if err != nil {
			return err
		}
		values, err := claimEditValues(tx, current, ownerID, change)
		if err != nil {
			return err
		}
		result := tx.Model(&updated).
			Clauses(clause.Returning{}).
			Where("id = ? AND added_by_user_id = ? AND content_type = ?",
				id, ownerID, contentTypeToDBValue(domain.ContentTypeClaim)).
			Updates(values)
		if result.Error != nil {
			return fmt.Errorf("failed to update claim: %w", result.Error)
		}
		if result.RowsAffected == 0 {
			return domain.ErrNotFound
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	return contentModelToDomain(&updated), nil
}

// LockedClaimIDs reports which of the given IDs are claims another user depends on.
func (r *GormContentRepository) LockedClaimIDs(ctx context.Context, ids []int) (map[int]bool, error) {
	return claimsWithOthers(r.db.WithContext(ctx), ids)
}

// DeleteOwnedClaim deletes an owned claim together with the owner's own
// perspectives and plan items on it. Another user's dependency blocks the delete:
// nothing is removed and domain.ErrClaimHasOthers is returned. A dependency is a
// perspective or plan item by another user, a child filed under the claim, or
// another user's claim that names it as parent or related item. The row lock and
// the dependency check run in the same transaction as the deletes.
func (r *GormContentRepository) DeleteOwnedClaim(ctx context.Context, id, ownerID int) error {
	claimType := contentTypeToDBValue(domain.ContentTypeClaim)
	return r.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if _, err := lockOwnedClaim(tx, id, ownerID); err != nil {
			return err
		}
		locked, err := claimsWithOthers(tx, []int{id})
		if err != nil {
			return err
		}
		if locked[id] {
			return domain.ErrClaimHasOthers
		}

		if err := tx.Exec("DELETE FROM perspectives WHERE content_id = ? AND user_id = ?", id, ownerID).Error; err != nil {
			return fmt.Errorf("failed to delete claim perspectives: %w", err)
		}
		if err := tx.Exec("DELETE FROM user_todos WHERE content_id = ? AND user_id = ?", id, ownerID).Error; err != nil {
			return fmt.Errorf("failed to delete claim plan items: %w", err)
		}
		if err := tx.Exec("DELETE FROM content WHERE id = ? AND added_by_user_id = ? AND content_type = ?",
			id, ownerID, claimType).Error; err != nil {
			return fmt.Errorf("failed to delete claim: %w", err)
		}
		return nil
	})
}

// AnonymizeOwnedClaim hands an owned claim to the [deleted] sentinel user. The row
// stays, so other users' perspectives and plan items on it keep their target.
func (r *GormContentRepository) AnonymizeOwnedClaim(ctx context.Context, id, ownerID int) error {
	result := r.db.WithContext(ctx).Exec(
		`UPDATE content SET added_by_user_id = (SELECT id FROM users WHERE username = ?), updated_at = NOW()
		 WHERE id = ? AND added_by_user_id = ? AND content_type = ?`,
		domain.DeletedUserUsername, id, ownerID, contentTypeToDBValue(domain.ContentTypeClaim))
	if result.Error != nil {
		return fmt.Errorf("failed to anonymize claim: %w", result.Error)
	}
	if result.RowsAffected == 0 {
		return domain.ErrNotFound
	}
	return nil
}

// lockOwnedClaim locks the owner's claim row until the transaction ends. A
// missing row, another user's row or a non-claim is domain.ErrNotFound.
func lockOwnedClaim(tx *gorm.DB, id, ownerID int) (*ContentModel, error) {
	var row ContentModel
	err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).
		Where("id = ? AND added_by_user_id = ? AND content_type = ?",
			id, ownerID, contentTypeToDBValue(domain.ContentTypeClaim)).
		Take(&row).Error
	if err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return nil, domain.ErrNotFound
		}
		return nil, fmt.Errorf("failed to lock claim: %w", err)
	}
	return &row, nil
}

// claimsWithOthers returns the IDs, among ids, of claims that another user depends on.
// An empty input issues no query.
func claimsWithOthers(db *gorm.DB, ids []int) (map[int]bool, error) {
	locked := make(map[int]bool)
	if len(ids) == 0 {
		return locked, nil
	}
	claimType := contentTypeToDBValue(domain.ContentTypeClaim)
	var found []int
	if err := db.Raw(claimDependencySQL, intsToArray(ids), claimType, claimType).Scan(&found).Error; err != nil {
		return nil, fmt.Errorf("failed to check claim dependencies: %w", err)
	}
	for _, id := range found {
		locked[id] = true
	}
	return locked, nil
}

// lockReadableLinks locks the linked content rows FOR KEY SHARE, so a concurrent
// edit of one of them waits, and checks that viewerID can read every one. Each
// missing or unreadable ID is invalid input. Duplicates count once.
func lockReadableLinks(tx *gorm.DB, ids []int, viewerID int) error {
	unique := uniqueInts(ids)
	if len(unique) == 0 {
		return nil
	}
	readable, args := contentAudience.readableSQL("", &viewerID)
	var found []int
	query := "SELECT id FROM content WHERE id = ANY(CAST(? AS bigint[])) AND (" + readable + ") FOR KEY SHARE"
	if err := tx.Raw(query, append([]any{intsToArray(unique)}, args...)...).Scan(&found).Error; err != nil {
		return fmt.Errorf("failed to lock related content: %w", err)
	}
	if len(found) < len(unique) {
		return fmt.Errorf("%w: related content not found", domain.ErrInvalidInput)
	}
	return nil
}

// claimEditValues turns a ClaimChange into the UPDATE's column values. The
// response keeps its other keys (response.parentContentId). custom_fields drops
// the Remove keys and merges Set. The related key is written by the repository
// from Related, never from Set.
func claimEditValues(tx *gorm.DB, current *ContentModel, ownerID int, change domain.ClaimChange) (map[string]any, error) {
	set := make(map[string]any, len(change.Set)+1)
	for k, v := range change.Set {
		set[k] = v
	}
	// The repository owns the related key: a Set entry for it is dropped.
	delete(set, domain.ClaimRelatedKey)
	remove := append([]string(nil), change.Remove...)
	if change.Related != nil {
		merged, err := mergedRelatedLinks(tx, current, ownerID, *change.Related)
		if err != nil {
			return nil, err
		}
		if len(merged) == 0 {
			remove = append(remove, domain.ClaimRelatedKey)
		} else {
			set[domain.ClaimRelatedKey] = merged
		}
	}

	setJSON, err := json.Marshal(set)
	if err != nil {
		return nil, fmt.Errorf("failed to marshal claim fields: %w", err)
	}
	fieldsExpr := "COALESCE(custom_fields, '{}'::jsonb)"
	fieldsArgs := make([]any, 0, len(remove)+1)
	for _, key := range remove {
		fieldsExpr += " - ?"
		fieldsArgs = append(fieldsArgs, key)
	}
	// NULL, not '{}', when no keys remain: NULL means unset (see the JSONB convention).
	fieldsExpr = "NULLIF((" + fieldsExpr + ") || ?::jsonb, '{}'::jsonb)"
	fieldsArgs = append(fieldsArgs, string(setJSON))

	values := map[string]any{
		"name":          change.Text,
		"response":      gorm.Expr("COALESCE(response, '{}'::jsonb) || jsonb_build_object('text', ?::text, 'html', ?::text)", change.Text, change.HTML),
		"custom_fields": gorm.Expr(fieldsExpr, fieldsArgs...),
		"updated_at":    gorm.Expr("NOW()"),
	}
	// nil keeps the stored privacy; only an explicit value is written.
	if change.Privacy != nil {
		values["privacy"] = privacyToDBValue(*change.Privacy)
	}
	return values, nil
}

// mergedRelatedLinks returns the links an edit leaves on the claim. An empty sent
// list clears them. Otherwise the sent IDs are verified (only the ones not
// already stored), and stored IDs the owner cannot read are kept, so a link that
// became private to someone else survives the owner's edit.
func mergedRelatedLinks(tx *gorm.DB, current *ContentModel, ownerID int, sent []int) ([]int, error) {
	sent = uniqueInts(sent)
	if len(sent) == 0 {
		return nil, nil
	}
	stored := storedRelatedIDs(current.CustomFields)
	if err := lockReadableLinks(tx, newIDs(sent, stored), ownerID); err != nil {
		return nil, err
	}
	kept, err := unreadableStoredLinks(tx, stored, sent, ownerID)
	if err != nil {
		return nil, err
	}
	merged := append(sent, kept...)
	if len(merged) > domain.MaxClaimRelatedItems {
		return nil, fmt.Errorf("%w: a claim can link at most %d items", domain.ErrInvalidInput, domain.MaxClaimRelatedItems)
	}
	return merged, nil
}

// unreadableStoredLinks returns the stored link IDs that still exist, that
// viewerID cannot read, and that the sent list does not already contain.
func unreadableStoredLinks(tx *gorm.DB, stored, sent []int, viewerID int) ([]int, error) {
	if len(stored) == 0 {
		return nil, nil
	}
	readable, args := contentAudience.readableSQL("", &viewerID)
	var hidden []int
	query := "SELECT id FROM content WHERE id = ANY(CAST(? AS bigint[])) AND NOT (" + readable + ")"
	if err := tx.Raw(query, append([]any{intsToArray(stored)}, args...)...).Scan(&hidden).Error; err != nil {
		return nil, fmt.Errorf("failed to read related content: %w", err)
	}
	inSent := make(map[int]bool, len(sent))
	for _, id := range sent {
		inSent[id] = true
	}
	var kept []int
	for _, id := range hidden {
		if !inSent[id] {
			kept = append(kept, id)
		}
	}
	return kept, nil
}

// claimParentID reads response.parentContentId, the content a claim is filed under.
func claimParentID(response json.RawMessage) (int, bool) {
	var body struct {
		ParentContentID *int `json:"parentContentId"`
	}
	if json.Unmarshal(response, &body) != nil || body.ParentContentID == nil {
		return 0, false
	}
	return *body.ParentContentID, true
}

// storedRelatedIDs reads the relatedContentIds a claim holds. A missing or
// malformed value reads as no links.
func storedRelatedIDs(customFields json.RawMessage) []int {
	var fields map[string]json.RawMessage
	if json.Unmarshal(customFields, &fields) != nil {
		return nil
	}
	var ids []int
	if json.Unmarshal(fields[domain.ClaimRelatedKey], &ids) != nil {
		return nil
	}
	return ids
}

// withRelatedLinks returns custom_fields with relatedContentIds set to ids.
func withRelatedLinks(customFields json.RawMessage, ids []int) (json.RawMessage, error) {
	fields := map[string]json.RawMessage{}
	if len(customFields) > 0 {
		if err := json.Unmarshal(customFields, &fields); err != nil {
			return nil, fmt.Errorf("failed to read claim fields: %w", err)
		}
	}
	if fields == nil {
		fields = map[string]json.RawMessage{}
	}
	linked, err := json.Marshal(uniqueInts(ids))
	if err != nil {
		return nil, fmt.Errorf("failed to marshal related content: %w", err)
	}
	fields[domain.ClaimRelatedKey] = linked
	out, err := json.Marshal(fields)
	if err != nil {
		return nil, fmt.Errorf("failed to marshal claim fields: %w", err)
	}
	return out, nil
}

// uniqueInts returns ids without repeats, in their first-seen order.
func uniqueInts(ids []int) []int {
	seen := make(map[int]bool, len(ids))
	out := make([]int, 0, len(ids))
	for _, id := range ids {
		if !seen[id] {
			seen[id] = true
			out = append(out, id)
		}
	}
	return out
}

// newIDs returns the IDs in ids that are not in existing.
func newIDs(ids, existing []int) []int {
	have := make(map[int]bool, len(existing))
	for _, id := range existing {
		have[id] = true
	}
	var out []int
	for _, id := range ids {
		if !have[id] {
			out = append(out, id)
		}
	}
	return out
}
