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
	"gorm.io/gorm"

	"github.com/CodeWarrior-debug/perspectize/backend/internal/core/domain"
	"github.com/CodeWarrior-debug/perspectize/backend/internal/perf/querycount"
)

// claimRepoFixture makes three users (claim owner, another user, a third user)
// and removes everything they created when the test ends.
type claimRepoFixture struct {
	db    *gorm.DB
	repo  *GormContentRepository
	owner int
	other int
	third int
}

func newClaimRepoFixture(t *testing.T) *claimRepoFixture {
	t.Helper()
	db := openLocalUserTodoTestDB(t)
	salt := time.Now().UnixNano() & 0xFFFFFF
	mkUser := func(label string) int {
		var id int
		require.NoError(t, db.Raw("INSERT INTO users (username) VALUES (?) RETURNING id",
			fmt.Sprintf("cr-%s-%06x", label, salt)).Scan(&id).Error)
		return id
	}
	f := &claimRepoFixture{db: db, repo: NewGormContentRepository(db)}
	f.owner = mkUser("o")
	f.other = mkUser("x")
	f.third = mkUser("t")

	t.Cleanup(func() {
		ids := []int{f.owner, f.other, f.third}
		// Children first: parent_content_id is ON DELETE RESTRICT.
		db.Exec("DELETE FROM content WHERE parent_content_id IS NOT NULL AND added_by_user_id IN ?", ids)
		db.Exec("DELETE FROM user_todos WHERE user_id IN ?", ids)
		db.Exec("DELETE FROM perspectives WHERE user_id IN ?", ids)
		db.Exec("DELETE FROM content WHERE added_by_user_id IN ?", ids)
		db.Exec("DELETE FROM users WHERE id IN ?", ids)
	})
	return f
}

// insertClaim writes a claim row directly, so each test controls its stored state.
func (f *claimRepoFixture) insertClaim(t *testing.T, owner int, name, privacy, response, customFields string) int {
	t.Helper()
	var id int
	require.NoError(t, f.db.Raw(
		`INSERT INTO content (name, content_type, added_by_user_id, privacy, response, custom_fields)
		 VALUES (?, ?, ?, ?, NULLIF(?, '')::jsonb, NULLIF(?, '')::jsonb) RETURNING id`,
		name, contentTypeToDBValue(domain.ContentTypeClaim), owner, privacy, response, customFields).Scan(&id).Error)
	return id
}

// insertContent writes a non-claim row, optionally filed under parent.
func (f *claimRepoFixture) insertContent(t *testing.T, owner int, privacy string, parent *int) int {
	t.Helper()
	var id int
	require.NoError(t, f.db.Raw(
		`INSERT INTO content (name, content_type, added_by_user_id, privacy, parent_content_id)
		 VALUES ('filed item', 'movie', ?, ?, ?) RETURNING id`, owner, privacy, parent).Scan(&id).Error)
	return id
}

func (f *claimRepoFixture) insertPerspective(t *testing.T, user, content int, privacy string) {
	t.Helper()
	require.NoError(t, f.db.Exec(
		`INSERT INTO perspectives (user_id, content_id, privacy) VALUES (?, ?, ?)`, user, content, privacy).Error)
}

func (f *claimRepoFixture) insertTodo(t *testing.T, user, content int) {
	t.Helper()
	consume, err := NewGormTodoActionRepository(f.db).GetByKey(context.Background(), nil, "consume")
	require.NoError(t, err)
	require.NoError(t, f.db.Exec(
		`INSERT INTO user_todos (user_id, content_id, action_id) VALUES (?, ?, ?)`, user, content, consume.ID).Error)
}

// storedClaim reads back the columns the repository writes.
func (f *claimRepoFixture) storedClaim(t *testing.T, id int) (name string, fields map[string]any, privacy string) {
	t.Helper()
	var row struct {
		Name         string
		CustomFields *string
		Privacy      string
	}
	require.NoError(t, f.db.Raw(`SELECT name, custom_fields::text AS custom_fields, privacy FROM content WHERE id = ?`, id).Scan(&row).Error)
	fields = map[string]any{}
	if row.CustomFields != nil {
		require.NoError(t, json.Unmarshal([]byte(*row.CustomFields), &fields))
	}
	return row.Name, fields, row.Privacy
}

// dependencyKinds are the six ways another user can depend on a claim.
var dependencyKinds = []string{"public perspective", "private perspective", "plan item", "child by parent_content_id", "claim by response.parentContentId", "claim by relatedContentIds"}

// addDependency makes user depend on claim in the given way.
func (f *claimRepoFixture) addDependency(t *testing.T, kind string, claim, user int) {
	t.Helper()
	switch kind {
	case "public perspective":
		f.insertPerspective(t, user, claim, "public")
	case "private perspective":
		f.insertPerspective(t, user, claim, "private")
	case "plan item":
		f.insertTodo(t, user, claim)
	case "child by parent_content_id":
		f.insertContent(t, user, "public", &claim)
	case "claim by response.parentContentId":
		f.insertClaim(t, user, "a claim filed under it", "public", fmt.Sprintf(`{"parentContentId":%d}`, claim), "")
	case "claim by relatedContentIds":
		f.insertClaim(t, user, "a claim linking it", "public", "", fmt.Sprintf(`{"relatedContentIds":[%d]}`, claim))
	default:
		t.Fatalf("unknown dependency kind %q", kind)
	}
}

// editChange is a minimal edit that writes text and a context key.
func editChange(text string) func(*domain.Content) (domain.ClaimChange, error) {
	return func(*domain.Content) (domain.ClaimChange, error) {
		return domain.ClaimChange{Text: text, HTML: text, Set: map[string]any{"effectiveDate": "2026-10-23"}, Remove: []string{"evaluateBy"}}, nil
	}
}

func TestLockedClaimIDs_EachDependencyKind(t *testing.T) {
	ctx := context.Background()
	f := newClaimRepoFixture(t)

	for _, kind := range dependencyKinds {
		t.Run("other user: "+kind, func(t *testing.T) {
			claim := f.insertClaim(t, f.owner, "Rates rose twice", "public", "", "")
			f.addDependency(t, kind, claim, f.other)
			got, err := f.repo.LockedClaimIDs(ctx, []int{claim})
			require.NoError(t, err)
			assert.True(t, got[claim], "another user's %s must lock the claim", kind)
		})

		t.Run("owner only: "+kind, func(t *testing.T) {
			claim := f.insertClaim(t, f.owner, "Rates rose twice", "public", "", "")
			f.addDependency(t, kind, claim, f.owner)
			got, err := f.repo.LockedClaimIDs(ctx, []int{claim})
			require.NoError(t, err)
			assert.False(t, got[claim], "the owner's own %s must not lock the claim", kind)
		})
	}

	t.Run("no dependency", func(t *testing.T) {
		claim := f.insertClaim(t, f.owner, "Rates rose twice", "public", "", "")
		got, err := f.repo.LockedClaimIDs(ctx, []int{claim})
		require.NoError(t, err)
		assert.False(t, got[claim])
	})

	t.Run("query budget: one statement for 1 or 50 ids, none for empty", func(t *testing.T) {
		claim := f.insertClaim(t, f.owner, "Rates rose twice", "public", "", "")
		f.addDependency(t, "plan item", claim, f.other)

		c := querycount.Attach(t, f.db)
		_, err := f.repo.LockedClaimIDs(ctx, []int{claim})
		require.NoError(t, err)
		c.AssertExactly(t, 1)

		ids := []int{claim}
		for i := 0; i < 49; i++ {
			ids = append(ids, 2_000_000_000+i)
		}
		c.Reset()
		got, err := f.repo.LockedClaimIDs(ctx, ids)
		require.NoError(t, err)
		c.AssertExactly(t, 1)
		assert.True(t, got[claim])

		c.Reset()
		empty, err := f.repo.LockedClaimIDs(ctx, nil)
		require.NoError(t, err)
		c.AssertExactly(t, 0)
		assert.Empty(t, empty)
	})
}

func TestUpdateClaim_RefusedWhenLocked(t *testing.T) {
	ctx := context.Background()
	f := newClaimRepoFixture(t)
	claim := f.insertClaim(t, f.owner, "Rates rose twice", "public", "", "")
	f.insertPerspective(t, f.other, claim, "public")

	called := false
	build := func(*domain.Content) (domain.ClaimChange, error) {
		called = true
		return editChange("Rates fell instead")(nil)
	}
	_, err := f.repo.UpdateClaim(ctx, claim, f.owner, build)
	require.ErrorIs(t, err, domain.ErrClaimHasOthers)
	assert.False(t, called, "build must not run for a locked claim")
	name, _, _ := f.storedClaim(t, claim)
	assert.Equal(t, "Rates rose twice", name, "a refused edit writes nothing")

	require.NoError(t, f.db.Exec("DELETE FROM perspectives WHERE content_id = ? AND user_id = ?", claim, f.other).Error)
	_, err = f.repo.UpdateClaim(ctx, claim, f.owner, editChange("Rates fell instead"))
	require.NoError(t, err)
	name, _, _ = f.storedClaim(t, claim)
	assert.Equal(t, "Rates fell instead", name)
}

// The dependency is written by another transaction that has not committed yet.
// UpdateClaim must wait on the row lock and then see the dependency.
func TestUpdateClaim_ConcurrentDependency(t *testing.T) {
	ctx := context.Background()
	f := newClaimRepoFixture(t)

	type result struct{ err error }
	run := func(t *testing.T, claim int) <-chan result {
		done := make(chan result, 1)
		go func() {
			_, err := f.repo.UpdateClaim(ctx, claim, f.owner, editChange("Rates fell instead"))
			done <- result{err}
		}()
		return done
	}
	waitOrFail := func(t *testing.T, done <-chan result) error {
		select {
		case r := <-done:
			return r.err
		case <-time.After(10 * time.Second):
			t.Fatal("UpdateClaim did not return after the dependency committed")
			return nil
		}
	}

	t.Run("perspective inserted by another open transaction", func(t *testing.T) {
		claim := f.insertClaim(t, f.owner, "Rates rose twice", "public", "", "")
		heldTx := f.db.Begin()
		require.NoError(t, heldTx.Error)
		t.Cleanup(func() { _ = heldTx.Rollback().Error })
		require.NoError(t, heldTx.Exec(`INSERT INTO perspectives (user_id, content_id, privacy) VALUES (?, ?, 'public')`, f.other, claim).Error)

		done := run(t, claim)
		select {
		case <-done:
			t.Fatal("UpdateClaim returned while the dependency was still uncommitted")
		case <-time.After(300 * time.Millisecond):
		}
		require.NoError(t, heldTx.Commit().Error)
		assert.ErrorIs(t, waitOrFail(t, done), domain.ErrClaimHasOthers)
	})

	t.Run("claim linking the target inserted by another open transaction", func(t *testing.T) {
		claim := f.insertClaim(t, f.owner, "Rates rose twice", "public", "", "")
		heldTx := f.db.Begin()
		require.NoError(t, heldTx.Error)
		t.Cleanup(func() { _ = heldTx.Rollback().Error })
		_, err := NewGormContentRepository(heldTx).CreateClaim(ctx, &domain.Content{
			Name:          "A claim that links the first",
			ContentType:   domain.ContentTypeClaim,
			AddedByUserID: f.other,
			Privacy:       domain.PrivacyPublic,
			CustomFields:  json.RawMessage(`{"effectiveDate":"2026-10-01"}`),
		}, []int{claim})
		require.NoError(t, err)

		done := run(t, claim)
		select {
		case <-done:
			t.Fatal("UpdateClaim returned while the linking claim was still uncommitted")
		case <-time.After(300 * time.Millisecond):
		}
		require.NoError(t, heldTx.Commit().Error)
		assert.ErrorIs(t, waitOrFail(t, done), domain.ErrClaimHasOthers)
	})
}

func TestUpdateClaim_MergesCustomFields(t *testing.T) {
	ctx := context.Background()
	f := newClaimRepoFixture(t)
	claim := f.insertClaim(t, f.owner, "Rates rose twice", "public", "",
		`{"effectiveDate":"2026-10-23","unrelated":"keep","evaluateBy":"2026-12-01"}`)

	_, err := f.repo.UpdateClaim(ctx, claim, f.owner, func(*domain.Content) (domain.ClaimChange, error) {
		return domain.ClaimChange{Text: "Rates rose twice", HTML: "Rates rose twice",
			Set: map[string]any{"contextHtml": "<p>Context</p>"}, Remove: []string{"evaluateBy"}}, nil
	})
	require.NoError(t, err)
	_, fields, _ := f.storedClaim(t, claim)
	assert.Equal(t, "2026-10-23", fields["effectiveDate"], "stored date survives an update that does not send it")
	assert.Equal(t, "keep", fields["unrelated"], "unrelated keys survive")
	assert.Equal(t, "<p>Context</p>", fields["contextHtml"])
	assert.NotContains(t, fields, "evaluateBy", "Remove deletes the key")

	_, err = f.repo.UpdateClaim(ctx, claim, f.owner, func(*domain.Content) (domain.ClaimChange, error) {
		return domain.ClaimChange{Text: "Rates rose twice", HTML: "Rates rose twice", Remove: []string{"unrelated"}}, nil
	})
	require.NoError(t, err)
	_, fields, _ = f.storedClaim(t, claim)
	assert.NotContains(t, fields, "unrelated")
	assert.Equal(t, "2026-10-23", fields["effectiveDate"])
}

func TestUpdateClaim_Related(t *testing.T) {
	ctx := context.Background()
	f := newClaimRepoFixture(t)
	claim := f.insertClaim(t, f.owner, "Rates rose twice", "public", "", "")
	publicItem := f.insertClaim(t, f.third, "A public claim", "public", "", "")
	hiddenItem := f.insertClaim(t, f.other, "Another user's private claim", "private", "", "")
	newPrivate := f.insertClaim(t, f.other, "A new private claim", "private", "", "")
	stored := fmt.Sprintf(`{"relatedContentIds":[%d,%d]}`, publicItem, hiddenItem)
	require.NoError(t, f.db.Exec(`UPDATE content SET custom_fields = ?::jsonb WHERE id = ?`, stored, claim).Error)

	relatedIDs := func(t *testing.T) []int {
		t.Helper()
		_, fields, _ := f.storedClaim(t, claim)
		raw, ok := fields[domain.ClaimRelatedKey]
		if !ok {
			return nil
		}
		var out []int
		for _, v := range raw.([]any) {
			out = append(out, int(v.(float64)))
		}
		return out
	}
	withRelated := func(ids *[]int) func(*domain.Content) (domain.ClaimChange, error) {
		return func(*domain.Content) (domain.ClaimChange, error) {
			return domain.ClaimChange{Text: "Rates rose twice", HTML: "Rates rose twice", Related: ids}, nil
		}
	}

	t.Run("a newly added private item of another user is invalid and writes nothing", func(t *testing.T) {
		sent := []int{newPrivate}
		_, err := f.repo.UpdateClaim(ctx, claim, f.owner, withRelated(&sent))
		require.ErrorIs(t, err, domain.ErrInvalidInput)
		assert.ElementsMatch(t, []int{publicItem, hiddenItem}, relatedIDs(t))
	})

	t.Run("a stored link that became hidden survives a non-empty replacement", func(t *testing.T) {
		sent := []int{publicItem}
		_, err := f.repo.UpdateClaim(ctx, claim, f.owner, withRelated(&sent))
		require.NoError(t, err)
		assert.ElementsMatch(t, []int{publicItem, hiddenItem}, relatedIDs(t))
	})

	t.Run("nil keeps the stored links", func(t *testing.T) {
		_, err := f.repo.UpdateClaim(ctx, claim, f.owner, withRelated(nil))
		require.NoError(t, err)
		assert.ElementsMatch(t, []int{publicItem, hiddenItem}, relatedIDs(t))
	})

	t.Run("an empty list clears all links", func(t *testing.T) {
		empty := []int{}
		_, err := f.repo.UpdateClaim(ctx, claim, f.owner, withRelated(&empty))
		require.NoError(t, err)
		assert.Nil(t, relatedIDs(t))
	})

	t.Run("the merged total above the limit is invalid and writes nothing", func(t *testing.T) {
		require.NoError(t, f.db.Exec(`UPDATE content SET custom_fields = ?::jsonb WHERE id = ?`, stored, claim).Error)
		var bulk []int
		require.NoError(t, f.db.Raw(`INSERT INTO content (name, content_type, added_by_user_id)
			SELECT 'bulk item', 'movie', ? FROM generate_series(1, ?) RETURNING id`, f.third, domain.MaxClaimRelatedItems).Scan(&bulk).Error)
		require.Len(t, bulk, domain.MaxClaimRelatedItems)

		// 50 sent plus the hidden link kept from storage is 51.
		_, err := f.repo.UpdateClaim(ctx, claim, f.owner, withRelated(&bulk))
		require.ErrorIs(t, err, domain.ErrInvalidInput)
		assert.ElementsMatch(t, []int{publicItem, hiddenItem}, relatedIDs(t))
	})
}

func TestCreateClaim_LinkedNotReadable(t *testing.T) {
	ctx := context.Background()
	f := newClaimRepoFixture(t)
	hidden := f.insertClaim(t, f.other, "Another user's private claim", "private", "", "")

	for name, links := range map[string][]int{"private item of another user": {hidden}, "missing id": {2_000_000_000}} {
		t.Run(name, func(t *testing.T) {
			_, err := f.repo.CreateClaim(ctx, &domain.Content{
				Name: "Linking claim", ContentType: domain.ContentTypeClaim, AddedByUserID: f.owner, Privacy: domain.PrivacyPublic,
			}, links)
			require.ErrorIs(t, err, domain.ErrInvalidInput)
			assert.Contains(t, err.Error(), "related content not found")
		})
	}

	var n int
	require.NoError(t, f.db.Raw("SELECT COUNT(*) FROM content WHERE name = 'Linking claim' AND added_by_user_id = ?", f.owner).Scan(&n).Error)
	assert.Equal(t, 0, n, "no row is inserted when a link is refused")
}

func TestCreateClaim_StoresLinksAndQueryBudget(t *testing.T) {
	ctx := context.Background()
	f := newClaimRepoFixture(t)
	target := f.insertClaim(t, f.other, "A public claim", "public", "", "")
	second := f.insertContent(t, f.other, "public", nil)

	t.Run("no linked ids is one insert", func(t *testing.T) {
		c := querycount.Attach(t, f.db)
		created, err := f.repo.CreateClaim(ctx, &domain.Content{
			Name: "No links here", ContentType: domain.ContentTypeClaim, AddedByUserID: f.owner, Privacy: domain.PrivacyPublic,
			CustomFields: json.RawMessage(`{"effectiveDate":"2026-10-01"}`),
		}, nil)
		require.NoError(t, err)
		c.AssertExactly(t, 1)
		_, fields, _ := f.storedClaim(t, created.ID)
		assert.NotContains(t, fields, domain.ClaimRelatedKey)
	})

	t.Run("linked ids are verified and stored under relatedContentIds", func(t *testing.T) {
		c := querycount.Attach(t, f.db)
		created, err := f.repo.CreateClaim(ctx, &domain.Content{
			Name: "With links here", ContentType: domain.ContentTypeClaim, AddedByUserID: f.owner, Privacy: domain.PrivacyPublic,
			CustomFields: json.RawMessage(`{"effectiveDate":"2026-10-01"}`),
		}, []int{target, second})
		require.NoError(t, err)
		c.AssertExactly(t, 2)
		_, fields, _ := f.storedClaim(t, created.ID)
		assert.Equal(t, "2026-10-01", fields["effectiveDate"])
		raw, ok := fields[domain.ClaimRelatedKey].([]any)
		require.True(t, ok)
		assert.Len(t, raw, 2)
	})
}

// The limit counts related items only: 50 links plus a parent is a valid claim.
func TestCreateClaim_FiftyLinksPlusParentAccepted(t *testing.T) {
	ctx := context.Background()
	f := newClaimRepoFixture(t)
	parent := f.insertContent(t, f.other, "public", nil)
	var bulk []int
	require.NoError(t, f.db.Raw(`INSERT INTO content (name, content_type, added_by_user_id, privacy)
		SELECT 'bulk item', 'movie', ?, 'public' FROM generate_series(1, ?) RETURNING id`,
		f.other, domain.MaxClaimRelatedItems).Scan(&bulk).Error)
	require.Len(t, bulk, domain.MaxClaimRelatedItems)

	created, err := f.repo.CreateClaim(ctx, &domain.Content{
		Name: "Fifty links and a parent", ContentType: domain.ContentTypeClaim, AddedByUserID: f.owner,
		Privacy:  domain.PrivacyPublic,
		Response: json.RawMessage(fmt.Sprintf(`{"text":"Fifty links and a parent","parentContentId":%d}`, parent)),
	}, bulk)

	require.NoError(t, err)
	_, fields, _ := f.storedClaim(t, created.ID)
	raw, ok := fields[domain.ClaimRelatedKey].([]any)
	require.True(t, ok)
	assert.Len(t, raw, domain.MaxClaimRelatedItems)
}

func TestUpdateClaim_QueryBudget(t *testing.T) {
	ctx := context.Background()
	f := newClaimRepoFixture(t)
	claim := f.insertClaim(t, f.owner, "Rates rose twice", "public", "", "")

	c := querycount.Attach(t, f.db)
	_, err := f.repo.UpdateClaim(ctx, claim, f.owner, editChange("Rates fell instead"))
	require.NoError(t, err)
	// Row lock, dependency check, write.
	c.AssertExactly(t, 3)
}

func TestDeleteOwnedClaim_BlockedByLinkOrChild(t *testing.T) {
	ctx := context.Background()
	f := newClaimRepoFixture(t)

	for _, kind := range []string{"plan item", "child by parent_content_id", "claim by relatedContentIds"} {
		t.Run(kind, func(t *testing.T) {
			claim := f.insertClaim(t, f.owner, "Rates rose twice", "public", "", "")
			f.addDependency(t, kind, claim, f.other)
			err := f.repo.DeleteOwnedClaim(ctx, claim, f.owner)
			require.ErrorIs(t, err, domain.ErrClaimHasOthers)
			name, _, _ := f.storedClaim(t, claim)
			assert.Equal(t, "Rates rose twice", name, "a refused delete keeps the row")
		})
	}

	t.Run("anonymising still works while blocked", func(t *testing.T) {
		claim := f.insertClaim(t, f.owner, "Rates rose twice", "public", "", "")
		f.insertPerspective(t, f.other, claim, "public")
		require.NoError(t, f.repo.AnonymizeOwnedClaim(ctx, claim, f.owner))

		var sentinel int
		require.NoError(t, f.db.Raw("SELECT id FROM users WHERE username = ?", domain.DeletedUserUsername).Scan(&sentinel).Error)
		var owner int
		require.NoError(t, f.db.Raw("SELECT added_by_user_id FROM content WHERE id = ?", claim).Scan(&owner).Error)
		assert.Equal(t, sentinel, owner)
		t.Cleanup(func() {
			f.db.Exec("DELETE FROM perspectives WHERE content_id = ?", claim)
			f.db.Exec("DELETE FROM content WHERE id = ?", claim)
		})
	})

	t.Run("query budget: lock, dependency check, two deletes, one more delete", func(t *testing.T) {
		claim := f.insertClaim(t, f.owner, "Rates rose twice", "public", "", "")
		c := querycount.Attach(t, f.db)
		require.NoError(t, f.repo.DeleteOwnedClaim(ctx, claim, f.owner))
		c.AssertExactly(t, 5)
	})
}
