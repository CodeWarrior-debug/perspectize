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

// errReadFailed is the only error text a data tool returns for a backend
// failure; details stay in the logs.
var errReadFailed = errors.New("couldn't read perspectives right now; try again shortly")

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

// NewPerspectiveData builds the data source. Both services are required.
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
		// The tool result reaches the model (and, via WebMCP, the browser's
		// agent), so log the real error and return a plain one.
		slog.ErrorContext(ctx, "assistant data: list perspectives", "viewer_id", viewer.UserID, "error", err)
		return nil, errReadFailed
	}

	contents, err := d.loadContents(ctx, res.Items)
	if err != nil {
		return nil, err
	}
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
			c := contents[*p.ContentID]
			if c == nil || !c.VisibleTo(viewerID) {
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

// loadContents fetches the content the perspectives name in one query, keyed by
// id. A missing row is absent from the map, which the caller treats as hidden.
func (d *PerspectiveData) loadContents(ctx context.Context, items []*domain.Perspective) (map[int]*domain.Content, error) {
	byID := map[int]*domain.Content{}
	var ids []int
	for _, p := range items {
		if p.ContentID == nil {
			continue
		}
		if _, seen := byID[*p.ContentID]; !seen {
			byID[*p.ContentID] = nil
			ids = append(ids, *p.ContentID)
		}
	}
	if len(ids) == 0 {
		return byID, nil
	}
	rows, err := d.content.GetByIDs(ctx, ids)
	if err != nil {
		// Same rule as the list error: log the real error, return a plain one.
		slog.ErrorContext(ctx, "assistant data: load content", "error", err)
		return nil, errReadFailed
	}
	for _, c := range rows {
		byID[c.ID] = c
	}
	return byID, nil
}

// contentTitle is the name users see for a content row.
func contentTitle(c *domain.Content) string {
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
