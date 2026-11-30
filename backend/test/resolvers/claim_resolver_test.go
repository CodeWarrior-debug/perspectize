package resolvers_test

import (
	"context"
	"encoding/json"
	"fmt"
	"sync/atomic"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/CodeWarrior-debug/perspectize/backend/internal/core/domain"
)

// claimOwnedBy returns a public claim row. customFields is the stored JSON, so
// a test can put claim-only keys in it.
func claimOwnedBy(id, owner int, customFields string) *domain.Content {
	return &domain.Content{
		ID: id, Name: "Two words", ContentType: domain.ContentTypeClaim, AddedByUserID: owner,
		Privacy:      domain.PrivacyPublic,
		Response:     json.RawMessage(`{"text":"Two words","html":"Two words"}`),
		CustomFields: json.RawMessage(customFields),
	}
}

// plainContent returns a public row of a non-claim type owned by owner.
func plainContent(id, owner int) *domain.Content {
	return &domain.Content{
		ID: id, Name: "A video", ContentType: domain.ContentTypeYouTubeVideo,
		AddedByUserID: owner, Privacy: domain.PrivacyPublic,
	}
}

// The test server's session user is ID 1 (injectAuthMiddleware).

func TestClaimCustomFields_NeverCarriesClaimOnlyKeys(t *testing.T) {
	repo := &mockContentRepository{
		getByIDFn: func(ctx context.Context, id int) (*domain.Content, error) {
			switch id {
			case 5:
				return claimOwnedBy(5, 1, `{"effectiveDate":"2026-10-01","contextHtml":"<p>Why</p>","relatedContentIds":[7]}`), nil
			case 7:
				return plainContent(7, 2), nil
			}
			return nil, domain.ErrNotFound
		},
	}
	server := setupTestServer(repo, &mockYouTubeClient{})
	defer server.Close()

	result := executeGraphQL(t, server, `{ contentByID(id: "5") { customFields contextHtml relatedContent { id } } }`)
	require.Empty(t, result.Errors)
	var data struct {
		ContentByID *struct {
			CustomFields   map[string]any `json:"customFields"`
			ContextHTML    *string        `json:"contextHtml"`
			RelatedContent []struct {
				ID string `json:"id"`
			} `json:"relatedContent"`
		} `json:"contentByID"`
	}
	require.NoError(t, json.Unmarshal(result.Data, &data))
	require.NotNil(t, data.ContentByID)
	assert.Equal(t, map[string]any{"effectiveDate": "2026-10-01"}, data.ContentByID.CustomFields)
	require.NotNil(t, data.ContentByID.ContextHTML)
	assert.Equal(t, "<p>Why</p>", *data.ContentByID.ContextHTML)
	require.Len(t, data.ContentByID.RelatedContent, 1)
	assert.Equal(t, "7", data.ContentByID.RelatedContent[0].ID)
}

func TestClaimCustomFields_EmptiedMapIsNull(t *testing.T) {
	repo := &mockContentRepository{
		getByIDFn: func(ctx context.Context, id int) (*domain.Content, error) {
			return claimOwnedBy(5, 1, `{"contextHtml":"<p>Why</p>"}`), nil
		},
	}
	server := setupTestServer(repo, &mockYouTubeClient{})
	defer server.Close()

	result := executeGraphQL(t, server, `{ contentByID(id: "5") { customFields relatedContent { id } } }`)
	require.Empty(t, result.Errors)
	assert.JSONEq(t, `{"contentByID": {"customFields": null, "relatedContent": []}}`, string(result.Data))
}

func TestRelatedContent_OmitsItemsTheViewerCannotRead(t *testing.T) {
	repo := &mockContentRepository{
		getByIDFn: func(ctx context.Context, id int) (*domain.Content, error) {
			switch id {
			case 5:
				return claimOwnedBy(5, 1, `{"relatedContentIds":[7,8,9]}`), nil
			case 7:
				return plainContent(7, 2), nil
			case 8:
				hidden := plainContent(8, 2)
				hidden.Privacy = domain.PrivacyPrivate
				return hidden, nil
			}
			return nil, domain.ErrNotFound // 9 is missing
		},
	}
	server := setupTestServer(repo, &mockYouTubeClient{})
	defer server.Close()

	result := executeGraphQL(t, server, `{ contentByID(id: "5") { relatedContent { id } } }`)
	require.Empty(t, result.Errors)
	assert.JSONEq(t, `{"contentByID": {"relatedContent": [{"id": "7"}]}}`, string(result.Data))
}

func TestIsLocked_NullForNonOwnerAndNonClaim(t *testing.T) {
	var lockCalls atomic.Int32
	repo := &mockContentRepository{
		getByIDFn: func(ctx context.Context, id int) (*domain.Content, error) {
			switch id {
			case 5:
				return claimOwnedBy(5, 2, `{}`), nil // someone else's claim
			case 6:
				return plainContent(6, 1), nil // the viewer's own non-claim row
			}
			return nil, domain.ErrNotFound
		},
		lockedClaimIDsFn: func(ctx context.Context, ids []int) (map[int]bool, error) {
			lockCalls.Add(1)
			return map[int]bool{5: true}, nil
		},
	}
	server := setupTestServer(repo, &mockYouTubeClient{})
	defer server.Close()

	result := executeGraphQL(t, server, `{ other: contentByID(id: "5") { isLocked } mine: contentByID(id: "6") { isLocked } }`)
	require.Empty(t, result.Errors)
	assert.JSONEq(t, `{"other": {"isLocked": null}, "mine": {"isLocked": null}}`, string(result.Data))
	assert.EqualValues(t, 0, lockCalls.Load(), "a non-owner must not reach the lock check")
}

func TestIsLocked_OwnerSeesLockState(t *testing.T) {
	repo := &mockContentRepository{
		getByIDFn: func(ctx context.Context, id int) (*domain.Content, error) {
			return claimOwnedBy(id, 1, `{}`), nil
		},
		lockedClaimIDsFn: func(ctx context.Context, ids []int) (map[int]bool, error) {
			return map[int]bool{5: true}, nil
		},
	}
	server := setupTestServer(repo, &mockYouTubeClient{})
	defer server.Close()

	result := executeGraphQL(t, server, `{ locked: contentByID(id: "5") { isLocked } open: contentByID(id: "6") { isLocked } }`)
	require.Empty(t, result.Errors)
	assert.JSONEq(t, `{"locked": {"isLocked": true}, "open": {"isLocked": false}}`, string(result.Data))
}

func TestUpdateClaim_LockedReturnsClaimLocked(t *testing.T) {
	repo := &mockContentRepository{
		updateClaimFn: func(ctx context.Context, id, ownerID int, build func(current *domain.Content) (domain.ClaimChange, error)) (*domain.Content, error) {
			return nil, domain.ErrClaimHasOthers
		},
	}
	server := setupTestServer(repo, &mockYouTubeClient{})
	defer server.Close()

	result := executeGraphQL(t, server, `mutation { updateClaim(id: "5", input: { text: "Two words" }) { id } }`)
	require.Len(t, result.Errors, 1)
	assert.Equal(t, "Others have built on this claim, so it can't be edited for now.", result.Errors[0].Message)
	assert.Equal(t, "CLAIM_LOCKED", result.Errors[0].Extensions["code"])
}

func TestDeleteClaim_HasOthersReturnsNewCopy(t *testing.T) {
	repo := &mockContentRepository{
		deleteOwnedClaimFn: func(ctx context.Context, id, ownerID int) error {
			return domain.ErrClaimHasOthers
		},
	}
	server := setupTestServer(repo, &mockYouTubeClient{})
	defer server.Close()

	result := executeGraphQL(t, server, `mutation { deleteClaim(id: "5") }`)
	require.Len(t, result.Errors, 1)
	assert.Equal(t, "Others have built on this claim, so it can't be deleted. Keep it as anonymous instead.", result.Errors[0].Message)
	assert.Equal(t, "CLAIM_HAS_OTHERS", result.Errors[0].Extensions["code"])
}

// evaluateBy: null must clear the stored date (ClearEvaluateBy); an omitted
// evaluateBy must leave it. The change is read from the repository's build step.
func TestUpdateClaim_EvaluateByNullClearsOmittedKeeps(t *testing.T) {
	cases := []struct {
		name       string
		mutation   string
		wantRemove bool
	}{
		{"explicit null clears", `mutation { updateClaim(id: "5", input: { text: "Two words", evaluateBy: null }) { id } }`, true},
		{"omitted keeps", `mutation { updateClaim(id: "5", input: { text: "Two words" }) { id } }`, false},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			var change domain.ClaimChange
			repo := &mockContentRepository{
				updateClaimFn: func(ctx context.Context, id, ownerID int, build func(current *domain.Content) (domain.ClaimChange, error)) (*domain.Content, error) {
					row := claimOwnedBy(id, ownerID, `{"evaluateBy":"2026-12-01"}`)
					var err error
					change, err = build(row)
					require.NoError(t, err)
					return row, nil
				},
			}
			server := setupTestServer(repo, &mockYouTubeClient{})
			defer server.Close()

			result := executeGraphQL(t, server, tc.mutation)
			require.Empty(t, result.Errors)
			_, sets := change.Set["evaluateBy"]
			assert.False(t, sets, "evaluateBy is never written as a value here")
			removed := false
			for _, k := range change.Remove {
				removed = removed || k == "evaluateBy"
			}
			assert.Equal(t, tc.wantRemove, removed)
		})
	}
}

func TestCreateClaim_PassesContextAndRelatedIDs(t *testing.T) {
	var linked []int
	var stored json.RawMessage
	repo := &mockContentRepository{
		getByIDFn: func(ctx context.Context, id int) (*domain.Content, error) {
			return plainContent(id, 2), nil
		},
		createClaimFn: func(ctx context.Context, claim *domain.Content, linkedIDs []int) (*domain.Content, error) {
			linked = linkedIDs
			stored = claim.CustomFields
			return claim, nil
		},
	}
	server := setupTestServer(repo, &mockYouTubeClient{})
	defer server.Close()

	result := executeGraphQL(t, server, `mutation { createClaim(input: { text: "Two words", userID: "1", contextHtml: "<p>Why</p>", relatedContentIDs: ["7", "8"] }) { contextHtml relatedContent { id } } }`)
	require.Empty(t, result.Errors)
	assert.Equal(t, []int{7, 8}, linked)
	assert.JSONEq(t, `{"contextHtml":"<p>Why</p>"}`, string(stored), "the context is stored under contextHtml")
}

// An unreadable related item comes back as one "invalid input" prefix, not two.
func TestCreateClaim_UnreadableRelatedItemMessage(t *testing.T) {
	repo := &mockContentRepository{
		createClaimFn: func(ctx context.Context, claim *domain.Content, linkedIDs []int) (*domain.Content, error) {
			return nil, fmt.Errorf("%w: related content not found", domain.ErrInvalidInput)
		},
	}
	server := setupTestServer(repo, &mockYouTubeClient{})
	defer server.Close()

	result := executeGraphQL(t, server, `mutation { createClaim(input: { text: "Two words", userID: "1", relatedContentIDs: ["7"] }) { id } }`)
	require.Len(t, result.Errors, 1)
	assert.Equal(t, "invalid input: related content not found", result.Errors[0].Message)
}

// relatedContentIDs: omitted and explicit null keep the stored links; [] clears
// them. gqlgen's decoding must keep those three apart.
func TestUpdateClaim_RelatedContentIDsSemantics(t *testing.T) {
	cases := []struct {
		name     string
		mutation string
		wantNil  bool
		wantLen  int
	}{
		{"omitted keeps", `mutation { updateClaim(id: "5", input: { text: "Two words" }) { id } }`, true, 0},
		{"null keeps", `mutation { updateClaim(id: "5", input: { text: "Two words", relatedContentIDs: null }) { id } }`, true, 0},
		{"empty list clears", `mutation { updateClaim(id: "5", input: { text: "Two words", relatedContentIDs: [] }) { id } }`, false, 0},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			var change domain.ClaimChange
			repo := &mockContentRepository{
				updateClaimFn: func(ctx context.Context, id, ownerID int, build func(current *domain.Content) (domain.ClaimChange, error)) (*domain.Content, error) {
					row := claimOwnedBy(id, ownerID, `{}`)
					var err error
					change, err = build(row)
					require.NoError(t, err)
					return row, nil
				},
			}
			server := setupTestServer(repo, &mockYouTubeClient{})
			defer server.Close()

			result := executeGraphQL(t, server, tc.mutation)
			require.Empty(t, result.Errors)
			if tc.wantNil {
				assert.Nil(t, change.Related)
			} else {
				require.NotNil(t, change.Related)
				assert.Empty(t, *change.Related)
			}
		})
	}
}
