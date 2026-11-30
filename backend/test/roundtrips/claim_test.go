package roundtrips

import (
	"fmt"
	"testing"
	"time"
)

const createClaimWithLinksMutation = `mutation($input: CreateClaimInput!) {
  createClaim(input: $input) { id name contextHtml relatedContent { id name } }
}`

// Two related items and a context block: one lock-and-verify per related item
// plus the insert, in one transaction.
func TestCreateClaimWithRelatedItems(t *testing.T) {
	h := newHarness(t)
	userID, token := h.user("claimlinks")
	a := h.content(userID, "claim-rel-a")
	b := h.content(userID, "claim-rel-b")
	h.warm(token)

	// BEGIN, lock-and-verify the related items (one statement), INSERT, COMMIT,
	// then one batch to load the related items for the response.
	data := h.roundTrips(5, token, createClaimWithLinksMutation, map[string]any{
		"input": map[string]any{
			"text": "the sky is blue", "userID": userID,
			"contextHtml":       "<p>Why it matters</p>",
			"relatedContentIDs": []int{a, b},
		},
	})
	c := decode[struct {
		ID      string `json:"id"`
		Context string `json:"contextHtml"`
		Related []struct {
			ID string `json:"id"`
		} `json:"relatedContent"`
	}](t, data, "createClaim")
	h.trackContent(c.ID)
	if len(c.Related) != 2 {
		t.Fatalf("want 2 related items, got %d", len(c.Related))
	}
}

// An update that replaces the links and sets the context, then reads both back.
func TestUpdateClaimWithRelatedItems(t *testing.T) {
	h := newHarness(t)
	userID, token := h.user("claimupdate")
	a := h.content(userID, "claim-upd-a")
	h.warm(token)
	created := decode[struct {
		ID string `json:"id"`
	}](t, h.gql(token, createClaimWithLinksMutation, map[string]any{
		"input": map[string]any{"text": "the sky is blue", "userID": userID},
	}), "createClaim")
	h.trackContent(created.ID)

	// Row lock, dependency check, related-item lock-and-verify, UPDATE, COMMIT
	// (the transaction), then the related-item batch and the lock batch.
	data := h.roundTrips(8, token, `mutation($id: ID!, $input: UpdateClaimInput!) {
  updateClaim(id: $id, input: $input) { id contextHtml relatedContent { id } isLocked }
}`, map[string]any{
		"id": created.ID,
		"input": map[string]any{
			"text": "the sky is still blue", "contextHtml": "<p>Context</p>",
			"relatedContentIDs": []int{a},
		},
	})
	u := decode[struct {
		ID      string `json:"id"`
		Context string `json:"contextHtml"`
		Locked  *bool  `json:"isLocked"`
		Related []struct {
			ID string `json:"id"`
		} `json:"relatedContent"`
	}](t, data, "updateClaim")
	if len(u.Related) != 1 || u.Locked == nil || *u.Locked {
		t.Fatalf("unexpected update result: %+v", u)
	}
}

// A list read of claims with related items and lock state. The round trips are
// the same for one claim and for three: the list, one batch of related items
// and one batch of lock states. Only the claim count changes the rows, not the statements.
func TestClaimListRelatedAndLocked(t *testing.T) {
	for _, n := range []int{1, 3} {
		t.Run(fmt.Sprintf("%d claims", n), func(t *testing.T) {
			h := newHarness(t)
			userID, token := h.user("claimlist")
			a := h.content(userID, "claim-list-a")
			b := h.content(userID, "claim-list-b")
			h.warm(token)

			tag := fmt.Sprintf("clm%d", time.Now().UnixNano())
			for i := 0; i < n; i++ {
				c := decode[struct {
					ID string `json:"id"`
				}](t, h.gql(token, createClaimWithLinksMutation, map[string]any{
					"input": map[string]any{
						"text": fmt.Sprintf("%s claim %d", tag, i), "userID": userID,
						"relatedContentIDs": []int{a, b},
					},
				}), "createClaim")
				h.trackContent(c.ID)
			}

			data := h.roundTrips(3, token, `query($tag: String!) {
  content(first: 10, filter: { contentType: CLAIM, search: $tag }) {
    items { id name relatedContent { id name } isLocked }
  }
}`, map[string]any{"tag": tag})
			page := decode[struct {
				Items []struct {
					ID      string `json:"id"`
					Related []struct {
						ID   string `json:"id"`
						Name string `json:"name"`
					} `json:"relatedContent"`
					Locked *bool `json:"isLocked"`
				} `json:"items"`
			}](t, data, "content")
			if len(page.Items) != n {
				t.Fatalf("want %d claims, got %d", n, len(page.Items))
			}
			for _, it := range page.Items {
				// Nothing depends on these claims, so each is owned by the viewer and unlocked.
				if len(it.Related) != 2 || it.Locked == nil || *it.Locked {
					t.Fatalf("want 2 related items and isLocked false; got related=%d locked=%v", len(it.Related), it.Locked)
				}
			}
		})
	}
}
