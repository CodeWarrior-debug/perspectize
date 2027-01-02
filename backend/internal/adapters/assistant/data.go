package assistant

import (
	"context"
	"errors"
	"fmt"
	"log/slog"

	"github.com/CodeWarrior-debug/perspectize/ai-tooling/jeeves"
	"github.com/CodeWarrior-debug/perspectize/backend/internal/core/domain"
	portservices "github.com/CodeWarrior-debug/perspectize/backend/internal/core/ports/services"
)

// ratingScale converts stored ratings (0–10000) to the 0–10 scale users see.
const ratingScale = 1000.0

// PerspectiveData implements jeeves.PerspectizeData over the backend's
// services, in-process. PerspectiveService enforces visibility; this adapter
// checks every row again before it reaches the model (defence in depth), so
// a future service change can't leak a hidden perspective into a prompt. The
// rule is domain.Audience, the one the SQL and the single-row resolver use,
// plus the content a perspective names, which the single-row resolver also
// hides from viewers who can't read it.
type PerspectiveData struct {
	perspectives portservices.PerspectiveService
	content      portservices.ContentService
}

var _ jeeves.PerspectizeData = (*PerspectiveData)(nil)

// NewPerspectiveData builds the data source. content may be nil only in tests
// that have no content rows: without it the content check and the titles are
// skipped. Production always wires it.
func NewPerspectiveData(p portservices.PerspectiveService, c portservices.ContentService) *PerspectiveData {
	return &PerspectiveData{perspectives: p, content: c}
}

// ListPerspectives implements jeeves.PerspectizeData.
func (d *PerspectiveData) ListPerspectives(ctx context.Context, viewer jeeves.Viewer, q jeeves.PerspectiveQuery) ([]jeeves.Perspective, error) {
	limit := q.Limit
	if limit <= 0 || limit > jeeves.MaxPerspectives {
		limit = jeeves.MaxPerspectives
	}
	params := domain.PerspectiveListParams{
		First:     &limit,
		SortBy:    domain.PerspectiveSortByCreatedAt,
		SortOrder: domain.SortOrderDesc,
		Filter:    &domain.PerspectiveFilter{},
	}
	// viewerID 0 is anonymous, the convention domain.Audience uses.
	viewerID := 0
	if !viewer.Anonymous() {
		viewerID = viewer.UserID
		id := viewer.UserID
		params.ViewerID = &id
	}
	switch {
	case q.Mine:
		if viewer.Anonymous() {
			return nil, nil
		}
		id := viewer.UserID
		params.Filter.UserID = &id
	case q.ContentID > 0:
		id := q.ContentID
		params.Filter.ContentID = &id
	default:
		return nil, fmt.Errorf("assistant data: a content id or Mine is required")
	}

	res, err := d.perspectives.ListPerspectives(ctx, params)
	if err != nil {
		return nil, fmt.Errorf("assistant data: list perspectives: %w", err)
	}

	contents := map[int]*domain.Content{}
	out := make([]jeeves.Perspective, 0, len(res.Items))
	for _, p := range res.Items {
		if !(domain.Audience{Privacy: p.Privacy, OwnerID: p.UserID}).ReadableBy(viewerID) {
			slog.WarnContext(ctx, "assistant data: dropped a hidden perspective the service returned",
				"perspective_id", p.ID, "viewer_id", viewerID)
			continue
		}
		jp := jeeves.Perspective{
			ID:         p.ID,
			OwnerID:    p.UserID,
			Mine:       viewerID > 0 && p.UserID == viewerID,
			Private:    p.Privacy != domain.PrivacyPublic,
			Quality:    displayRating(p.Quality),
			Agreement:  displayRating(p.Agreement),
			Importance: displayRating(p.Importance),
			Confidence: displayRating(p.Confidence),
			Like:       deref(p.Like),
			Review:     deref(p.Review),
			Labels:     p.Labels,
			CreatedAt:  p.CreatedAt,
		}
		if p.ContentID != nil {
			c, err := d.loadContent(ctx, contents, *p.ContentID)
			if err != nil {
				return nil, err
			}
			if c != nil && !c.VisibleTo(viewerID) {
				slog.WarnContext(ctx, "assistant data: dropped a perspective on content the viewer cannot read",
					"perspective_id", p.ID, "content_id", *p.ContentID, "viewer_id", viewerID)
				continue
			}
			jp.ContentID = *p.ContentID
			jp.ContentTitle = contentTitle(c)
		}
		out = append(out, jp)
	}
	return out, nil
}

// loadContent fetches the content a perspective names, once per call. A missing
// row answers nil, which the caller treats as hidden. Any other error fails the
// whole answer rather than dropping rows silently. With no content port wired
// (tests only) it answers nil and the content check is skipped.
func (d *PerspectiveData) loadContent(ctx context.Context, cache map[int]*domain.Content, id int) (*domain.Content, error) {
	if c, ok := cache[id]; ok {
		return c, nil
	}
	if d.content == nil {
		return nil, nil
	}
	c, err := d.content.GetByID(ctx, id)
	if err != nil {
		if errors.Is(err, domain.ErrNotFound) {
			cache[id] = nil
			return nil, nil
		}
		return nil, fmt.Errorf("assistant data: load content: %w", err)
	}
	cache[id] = c
	return c, nil
}

// contentTitle is the name users see for a content row, or empty when there is
// no readable content.
func contentTitle(c *domain.Content) string {
	if c == nil {
		return ""
	}
	if c.DisplayTitle != nil && *c.DisplayTitle != "" {
		return *c.DisplayTitle
	}
	return c.Name
}

func displayRating(v *int) *float64 {
	if v == nil {
		return nil
	}
	f := float64(*v) / ratingScale
	return &f
}

func deref(s *string) string {
	if s == nil {
		return ""
	}
	return *s
}
