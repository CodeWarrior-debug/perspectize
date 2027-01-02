package services

import (
	"context"
	"encoding/json"

	"github.com/CodeWarrior-debug/perspectize/backend/internal/core/domain"
)

// CreatePerspectiveInput contains the data needed to create a perspective
type CreatePerspectiveInput struct {
	UserID                int
	ContentID             *int
	Quality               *int
	Agreement             *int
	Importance            *int
	Confidence            *int
	Like                  *string
	Privacy               *domain.Privacy
	Description           *string
	Category              *string
	Parts                 []int
	Labels                []string
	CategorizedRatings    []domain.CategorizedRating
	Feelings              []domain.FeelingEntry
	PrimaryPerspectiveID  *int
	RelatedPerspectiveIDs []int
	CustomFields          json.RawMessage
	Review                *string
}

// UpdatePerspectiveInput contains the data needed to update a perspective
type UpdatePerspectiveInput struct {
	ID                    int
	ContentID             *int
	Quality               *int
	Agreement             *int
	Importance            *int
	Confidence            *int
	Like                  *string
	Privacy               *domain.Privacy
	Description           *string
	Category              *string
	Parts                 []int
	Labels                []string
	CategorizedRatings    []domain.CategorizedRating
	Feelings              []domain.FeelingEntry
	PrimaryPerspectiveID  *int
	RelatedPerspectiveIDs []int
	CustomFields          json.RawMessage
	Review                *string

	// Clear* requests that the matching field be reset to "no value". Set only
	// by the GraphQL adapter (modelToUpdatePerspectiveInput in helpers.go) when
	// the client sent an explicit null (or, for Feelings/CustomFields, an empty
	// list/object) -- distinct from omitting the field, which leaves it
	// unchanged. When true, the paired value field above is ignored. Without
	// these flags a rating, review, feelings, or customFields could not be
	// cleared once set.
	ClearQuality      bool
	ClearAgreement    bool
	ClearImportance   bool
	ClearConfidence   bool
	ClearLike         bool
	ClearReview       bool
	ClearCustomFields bool
	ClearFeelings     bool
}

// PerspectiveService defines the contract for perspective business logic
type PerspectiveService interface {
	// Create creates a new perspective with validation
	Create(ctx context.Context, input CreatePerspectiveInput, actorUserID int) (*domain.Perspective, error)

	// GetByID retrieves a perspective by ID with no visibility check. Only for
	// callers that authorize by other means; read paths use GetVisible.
	GetByID(ctx context.Context, id int) (*domain.Perspective, error)

	// GetVisible retrieves a perspective the viewer may read: public rows, or
	// private rows the viewer owns. A hidden row returns domain.ErrNotFound so
	// its existence isn't disclosed. viewerID is nil for an anonymous caller.
	GetVisible(ctx context.Context, viewerID *int, id int) (*domain.Perspective, error)

	// Update updates an existing perspective on behalf of actorUserID, who
	// must own it (domain.ErrForbidden for someone else's public perspective,
	// domain.ErrNotFound for a missing or non-public one).
	Update(ctx context.Context, input UpdatePerspectiveInput, actorUserID int) (*domain.Perspective, error)

	// Delete removes a perspective on behalf of actorUserID, who must own it.
	// Returns domain.ErrForbidden when the actor isn't the owner, and
	// domain.ErrNotFound when the id doesn't exist.
	Delete(ctx context.Context, id int, actorUserID int) error

	// ListPerspectives retrieves a paginated list of perspectives
	ListPerspectives(ctx context.Context, params domain.PerspectiveListParams) (*domain.PaginatedPerspectives, error)

	// AggregateByContentIDs computes the public-perspective count and average
	// Quality rating for each given content ID, batched into a single query.
	AggregateByContentIDs(ctx context.Context, contentIDs []int) (map[int]*domain.PerspectiveAggregate, error)

	// CountVisibleByContentIDs counts, per content ID, the perspectives viewerID
	// may read (public plus their own), batched into a single query. Absent
	// IDs have none visible.
	CountVisibleByContentIDs(ctx context.Context, contentIDs []int, viewerID *int) (map[int]int, error)

	// FeelingStats computes count/average/stddev for perspectives carrying the
	// given feeling (see domain.FeelingStats), scoped to one content ID or,
	// when contentID is nil, every perspective.
	FeelingStats(ctx context.Context, contentID *int, emoji string, label *string, viewerID *int) (*domain.FeelingStats, error)

	// CustomFieldStats computes how many perspectives set the given
	// CustomFields top-level key (see domain.CustomFieldStats), scoped to one
	// content ID or, when contentID is nil, every perspective.
	CustomFieldStats(ctx context.Context, contentID *int, key string, viewerID *int) (*domain.CustomFieldStats, error)
}
