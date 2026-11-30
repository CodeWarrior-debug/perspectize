package postgres

// Run against the local throwaway testdb only; see openLocalUserTodoTestDB.

import (
	"context"
	"encoding/json"
	"fmt"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/CodeWarrior-debug/perspectize/backend/internal/core/domain"
)

// storedResponse reads back a row's response JSON.
func (f *claimRepoFixture) storedResponse(t *testing.T, id int) map[string]any {
	t.Helper()
	var raw string
	require.NoError(t, f.db.Raw(`SELECT response::text FROM content WHERE id = ?`, id).Scan(&raw).Error)
	out := map[string]any{}
	require.NoError(t, json.Unmarshal([]byte(raw), &out))
	return out
}

// rowSnapshot is everything an operation must leave alone on a row, and on the
// dependencies other users hold on it.
type rowSnapshot struct {
	name        string
	fields      map[string]any
	privacy     string
	owner       int
	perspective int
	todos       int
}

func (f *claimRepoFixture) snapshot(t *testing.T, id int) rowSnapshot {
	t.Helper()
	name, fields, privacy := f.storedClaim(t, id)
	var owner, perspectives, todos int
	require.NoError(t, f.db.Raw("SELECT COALESCE(MAX(added_by_user_id), 0) FROM content WHERE id = ?", id).Scan(&owner).Error)
	require.NoError(t, f.db.Raw("SELECT COUNT(*) FROM perspectives WHERE content_id = ?", id).Scan(&perspectives).Error)
	require.NoError(t, f.db.Raw("SELECT COUNT(*) FROM user_todos WHERE content_id = ?", id).Scan(&todos).Error)
	return rowSnapshot{name: name, fields: fields, privacy: privacy, owner: owner, perspective: perspectives, todos: todos}
}

// TestClaimScope_NotOwnedOrNotClaimIsNotFound: an edit, delete or anonymise by
// the owner of a row that is someone else's claim, not a claim, or missing is
// domain.ErrNotFound, and changes nothing, including the other users' perspectives
// and plan items on the row.
func TestClaimScope_NotOwnedOrNotClaimIsNotFound(t *testing.T) {
	ctx := context.Background()
	f := newClaimRepoFixture(t)

	targets := map[string]func(t *testing.T) int{
		"another user's claim": func(t *testing.T) int {
			c := f.insertClaim(t, f.other, "Another user's claim", "public", "", `{"effectiveDate":"2026-10-01"}`)
			f.insertPerspective(t, f.third, c, "public")
			f.insertPerspective(t, f.owner, c, "public")
			f.insertTodo(t, f.third, c)
			f.insertTodo(t, f.owner, c)
			return c
		},
		"a non-claim row the owner holds": func(t *testing.T) int {
			c := f.insertContent(t, f.owner, "public", nil)
			f.insertPerspective(t, f.third, c, "public")
			f.insertTodo(t, f.third, c)
			return c
		},
		"a missing id": func(t *testing.T) int { return 2_000_000_000 },
	}

	for name, make := range targets {
		t.Run("UpdateClaim on "+name, func(t *testing.T) {
			id := make(t)
			before := f.snapshot(t, id)
			called := false
			_, err := f.repo.UpdateClaim(ctx, id, f.owner, func(*domain.Content) (domain.ClaimChange, error) {
				called = true
				return editChange("Rates fell instead")(nil)
			})
			require.ErrorIs(t, err, domain.ErrNotFound)
			assert.False(t, called, "build must not run")
			assert.Equal(t, before, f.snapshot(t, id))
		})

		t.Run("DeleteOwnedClaim on "+name, func(t *testing.T) {
			id := make(t)
			before := f.snapshot(t, id)
			require.ErrorIs(t, f.repo.DeleteOwnedClaim(ctx, id, f.owner), domain.ErrNotFound)
			assert.Equal(t, before, f.snapshot(t, id))
		})

		t.Run("AnonymizeOwnedClaim on "+name, func(t *testing.T) {
			id := make(t)
			before := f.snapshot(t, id)
			require.ErrorIs(t, f.repo.AnonymizeOwnedClaim(ctx, id, f.owner), domain.ErrNotFound)
			assert.Equal(t, before, f.snapshot(t, id))
		})
	}
}

// TestUpdateClaim_PrivacyAndParentSurviveEdits: a privacy change is written, the
// response keeps parentContentId and takes the new text, and a nil privacy keeps
// the stored one.
func TestUpdateClaim_PrivacyAndParentSurviveEdits(t *testing.T) {
	ctx := context.Background()
	f := newClaimRepoFixture(t)
	parent := f.insertContent(t, f.owner, "public", nil)

	created, err := f.repo.CreateClaim(ctx, &domain.Content{
		Name:          "First claim text",
		ContentType:   domain.ContentTypeClaim,
		AddedByUserID: f.owner,
		Privacy:       domain.PrivacyPublic,
		Response:      json.RawMessage(fmt.Sprintf(`{"text":"First claim text","html":"First claim text","parentContentId":%d}`, parent)),
		CustomFields:  json.RawMessage(`{"effectiveDate":"2026-10-01"}`),
	}, nil)
	require.NoError(t, err)

	private := domain.PrivacyPrivate
	_, err = f.repo.UpdateClaim(ctx, created.ID, f.owner, func(*domain.Content) (domain.ClaimChange, error) {
		return domain.ClaimChange{Text: "Second claim text", HTML: "Second claim text", Privacy: &private}, nil
	})
	require.NoError(t, err)
	_, _, privacy := f.storedClaim(t, created.ID)
	assert.Equal(t, "private", privacy, "an explicit privacy is written")
	response := f.storedResponse(t, created.ID)
	assert.Equal(t, float64(parent), response["parentContentId"], "the merge keeps the parent")
	assert.Equal(t, "Second claim text", response["text"])

	_, err = f.repo.UpdateClaim(ctx, created.ID, f.owner, func(*domain.Content) (domain.ClaimChange, error) {
		return domain.ClaimChange{Text: "Third claim text", HTML: "Third claim text"}, nil
	})
	require.NoError(t, err)
	_, _, privacy = f.storedClaim(t, created.ID)
	assert.Equal(t, "private", privacy, "a nil privacy keeps the stored one")
	response = f.storedResponse(t, created.ID)
	assert.Equal(t, float64(parent), response["parentContentId"])
	assert.Equal(t, "Third claim text", response["text"])
}

// TestCreateClaim_ParentIsNotARelatedLink: a parent is a filing, not a link. A
// claim filed under X with no related items stores no relatedContentIds.
func TestCreateClaim_ParentIsNotARelatedLink(t *testing.T) {
	ctx := context.Background()
	f := newClaimRepoFixture(t)
	parent := f.insertContent(t, f.owner, "public", nil)

	created, err := f.repo.CreateClaim(ctx, &domain.Content{
		Name:          "Filed under a parent",
		ContentType:   domain.ContentTypeClaim,
		AddedByUserID: f.owner,
		Privacy:       domain.PrivacyPublic,
		Response:      json.RawMessage(fmt.Sprintf(`{"text":"Filed under a parent","parentContentId":%d}`, parent)),
		CustomFields:  json.RawMessage(`{"effectiveDate":"2026-10-01"}`),
	}, nil)
	require.NoError(t, err)
	_, fields, _ := f.storedClaim(t, created.ID)
	assert.NotContains(t, fields, domain.ClaimRelatedKey)
	assert.Equal(t, float64(parent), f.storedResponse(t, created.ID)["parentContentId"])
}

// A claim filed under X is a dependency of X. Its insert holds the parent's
// lock, so an edit of X waits for it and then refuses.
func TestCreateClaim_FiledUnderHeldClaim_BlocksUpdate(t *testing.T) {
	ctx := context.Background()
	f := newClaimRepoFixture(t)
	target := f.insertClaim(t, f.owner, "Rates rose twice", "public", "", "")

	heldTx := f.db.Begin()
	require.NoError(t, heldTx.Error)
	t.Cleanup(func() { _ = heldTx.Rollback().Error })
	_, err := NewGormContentRepository(heldTx).CreateClaim(ctx, &domain.Content{
		Name:          "A claim filed under it",
		ContentType:   domain.ContentTypeClaim,
		AddedByUserID: f.other,
		Privacy:       domain.PrivacyPublic,
		Response:      json.RawMessage(fmt.Sprintf(`{"text":"A claim filed under it","parentContentId":%d}`, target)),
		CustomFields:  json.RawMessage(`{"effectiveDate":"2026-10-01"}`),
	}, nil)
	require.NoError(t, err)

	type result struct{ err error }
	done := make(chan result, 1)
	go func() {
		_, err := f.repo.UpdateClaim(ctx, target, f.owner, editChange("Rates fell instead"))
		done <- result{err}
	}()
	select {
	case <-done:
		t.Fatal("UpdateClaim returned while the filed claim was still uncommitted")
	case <-time.After(300 * time.Millisecond):
	}
	require.NoError(t, heldTx.Commit().Error)
	select {
	case r := <-done:
		assert.ErrorIs(t, r.err, domain.ErrClaimHasOthers)
	case <-time.After(10 * time.Second):
		t.Fatal("UpdateClaim did not return after the filed claim committed")
	}
}

// The related key in Set is never written: relatedContentIds changes only through Related.
func TestUpdateClaim_SetCannotWriteRelatedKey(t *testing.T) {
	ctx := context.Background()
	f := newClaimRepoFixture(t)
	linked := f.insertContent(t, f.third, "public", nil)
	claim := f.insertClaim(t, f.owner, "Rates rose twice", "public", "",
		fmt.Sprintf(`{"effectiveDate":"2026-10-01","relatedContentIds":[%d]}`, linked))

	_, err := f.repo.UpdateClaim(ctx, claim, f.owner, func(*domain.Content) (domain.ClaimChange, error) {
		return domain.ClaimChange{Text: "Rates rose twice", HTML: "Rates rose twice",
			Set: map[string]any{domain.ClaimRelatedKey: []int{999}}}, nil
	})
	require.NoError(t, err)
	_, fields, _ := f.storedClaim(t, claim)
	assert.Equal(t, []any{float64(linked)}, fields[domain.ClaimRelatedKey])
}

// An update that leaves no custom_fields keys writes NULL, not an empty object.
func TestUpdateClaim_EmptyFieldsWriteNull(t *testing.T) {
	ctx := context.Background()
	f := newClaimRepoFixture(t)
	claim := f.insertClaim(t, f.owner, "Rates rose twice", "public", "", `{"effectiveDate":"2026-10-01"}`)

	_, err := f.repo.UpdateClaim(ctx, claim, f.owner, func(*domain.Content) (domain.ClaimChange, error) {
		return domain.ClaimChange{Text: "Rates rose twice", HTML: "Rates rose twice", Remove: []string{"effectiveDate"}}, nil
	})
	require.NoError(t, err)
	var isNull bool
	require.NoError(t, f.db.Raw("SELECT custom_fields IS NULL FROM content WHERE id = ?", claim).Scan(&isNull).Error)
	assert.True(t, isNull, "no keys left must store NULL")
}

// Exactly 50 related items are accepted on create and on update; 51 are refused.
func TestClaimRelated_ExactlyFiftyAccepted(t *testing.T) {
	ctx := context.Background()
	f := newClaimRepoFixture(t)
	var bulk []int
	require.NoError(t, f.db.Raw(`INSERT INTO content (name, content_type, added_by_user_id)
		SELECT 'bulk item', 'movie', ? FROM generate_series(1, ?) RETURNING id`, f.third, domain.MaxClaimRelatedItems).Scan(&bulk).Error)
	require.Len(t, bulk, domain.MaxClaimRelatedItems)

	t.Run("create accepts exactly 50", func(t *testing.T) {
		created, err := f.repo.CreateClaim(ctx, &domain.Content{
			Name: "Fifty links", ContentType: domain.ContentTypeClaim, AddedByUserID: f.owner, Privacy: domain.PrivacyPublic,
			CustomFields: json.RawMessage(`{"effectiveDate":"2026-10-01"}`),
		}, bulk)
		require.NoError(t, err)
		_, fields, _ := f.storedClaim(t, created.ID)
		assert.Len(t, fields[domain.ClaimRelatedKey], domain.MaxClaimRelatedItems)
	})

	t.Run("create refuses 51", func(t *testing.T) {
		// A real, readable 51st item, so only the cap can refuse the list.
		extra := f.insertContent(t, f.third, "public", nil)
		tooMany := append(append([]int(nil), bulk...), extra)
		_, err := f.repo.CreateClaim(ctx, &domain.Content{
			Name: "Too many links", ContentType: domain.ContentTypeClaim, AddedByUserID: f.owner, Privacy: domain.PrivacyPublic,
		}, tooMany)
		require.ErrorIs(t, err, domain.ErrInvalidInput)
	})

	t.Run("update accepts exactly 50", func(t *testing.T) {
		claim := f.insertClaim(t, f.owner, "Rates rose twice", "public", "", `{"effectiveDate":"2026-10-01"}`)
		_, err := f.repo.UpdateClaim(ctx, claim, f.owner, func(*domain.Content) (domain.ClaimChange, error) {
			return domain.ClaimChange{Text: "Rates rose twice", HTML: "Rates rose twice", Related: &bulk}, nil
		})
		require.NoError(t, err)
		_, fields, _ := f.storedClaim(t, claim)
		assert.Len(t, fields[domain.ClaimRelatedKey], domain.MaxClaimRelatedItems)
	})
}
