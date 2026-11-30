package services

import (
	"context"

	"github.com/CodeWarrior-debug/perspectize/backend/internal/core/domain"
)

// CreateClaimInput holds the input for creating a claim content entry.
// ParentContentID is optional: a claim may stand alone. EffectiveDate and
// EvaluateBy (YYYY-MM-DD) are stored only when sent; nil or empty means unset.
type CreateClaimInput struct {
	Text            string
	UserID          int
	ParentContentID *int
	EffectiveDate   *string
	EvaluateBy      *string
	// Privacy is nil for the default (PUBLIC). PRIVATE keeps the claim owner-only.
	Privacy *domain.Privacy
	// ContextHTML is the optional context block. Nil or no visible text means none.
	ContextHTML *string
	// RelatedContentIDs are the items the claim links to. Nil or empty means none.
	RelatedContentIDs *[]int
}

// CreateWebPageInput holds the input for saving a webpage.
type CreateWebPageInput struct {
	URL string
	// Roles are the adder's picks (the first is primary). Nil or empty means none:
	// nothing is detected.
	Roles []domain.WebPageRole
	// ParentContentID files the page under a WEBSITE row on the same host.
	ParentContentID *int
	// ParentValidated is set only by the import worker, after it found or created
	// the parent website itself and staging checked every row is on that site. It
	// skips the per-page parent read. Public mutations must never set it.
	ParentValidated bool
	// Prefetched, when set, replaces the network fetch (import files carry the facts).
	Prefetched *domain.WebPageMeta
}

// UpdateClaimInput holds the input for editing a claim's text, dates, context
// and links. ActorUserID must own the claim. Nil or empty EffectiveDate keeps
// the stored one; nil EvaluateBy keeps the stored one, while empty EvaluateBy
// or ClearEvaluateBy removes it.
type UpdateClaimInput struct {
	ContentID     int
	ActorUserID   int
	Text          string
	EffectiveDate *string
	EvaluateBy    *string
	// ClearEvaluateBy removes the stored evaluate-by date (an explicit null from the client).
	ClearEvaluateBy bool
	// ContextHTML nil keeps the stored context; no visible text clears it.
	ContextHTML *string
	// RelatedContentIDs nil keeps the stored links; an empty list clears them.
	RelatedContentIDs *[]int
	// Privacy is nil to keep the stored privacy.
	Privacy *domain.Privacy
}

// DeleteClaimInput holds the input for deleting a claim. ActorUserID must own it.
// KeepAnonymous hands the claim to the [deleted] sentinel user instead of deleting it.
type DeleteClaimInput struct {
	ContentID     int
	ActorUserID   int
	KeepAnonymous bool
}

// CreatePassageInput holds the input for creating (or finding) a Bible passage
// content entry. EndChapter/EndVerse equal StartChapter/StartVerse for a single verse.
type CreatePassageInput struct {
	BookID       int
	StartChapter int
	StartVerse   int
	EndChapter   int
	EndVerse     int
	UserID       int
}

// ContentService defines the contract for content business logic
type ContentService interface {
	// CreateFromYouTube creates content from a YouTube URL, attributed to the given user
	CreateFromYouTube(ctx context.Context, url string, userID int) (*domain.Content, error)
	// CreateFromMovie creates MOVIE content from a TMDB or IMDb movie URL (or bare IMDb id), attributed to the given user.
	// If the movie already exists, returns the existing content along with ErrAlreadyExists.
	CreateFromMovie(ctx context.Context, rawURL string, userID int) (*domain.Content, error)

	// CreateFromPassage finds or creates the BIBLE_PASSAGE content row for a verse range.
	// If the range already exists, returns the existing content along with ErrAlreadyExists.
	CreateFromPassage(ctx context.Context, input CreatePassageInput) (*domain.Content, error)

	// SetPassageDisplayTitle sets a passage's optional title, first-write-wins. If a title already
	// exists, the existing title is kept and returned on the content (not an error).
	SetPassageDisplayTitle(ctx context.Context, contentID int, title string) (*domain.Content, error)

	// ClearPassageDisplayTitle resets a passage's title to NULL so it can be set again.
	// Callers are responsible for authorizing (admin-only).
	ClearPassageDisplayTitle(ctx context.Context, contentID int) (*domain.Content, error)

	// PassageText returns the stored BSB text for the verse-ordinal range startVerseID..endVerseID.
	PassageText(ctx context.Context, startVerseID, endVerseID int) (*domain.PassageText, error)

	// PassageInterlinear returns word alignment for the verse-ordinal range startVerseID..endVerseID.
	// Verses without alignment data are absent from the result (not an error).
	PassageInterlinear(ctx context.Context, startVerseID, endVerseID int) (*domain.PassageInterlinear, error)

	// GetByID retrieves content by ID
	GetByID(ctx context.Context, id int) (*domain.Content, error)
	// GetByIDs loads many content rows in one query (the content dataloader);
	// missing ids are absent.
	GetByIDs(ctx context.Context, ids []int) ([]*domain.Content, error)

	// ListContent retrieves a paginated list of content
	ListContent(ctx context.Context, params domain.ContentListParams) (*domain.PaginatedContent, error)

	// CreateClaim creates a new claim content entry associated with a parent content item
	CreateClaim(ctx context.Context, input CreateClaimInput) (*domain.Content, error)

	// UpdateClaim edits an owned claim's text, dates, context and related items.
	// A claim the actor does not own is domain.ErrNotFound, and a claim another
	// user depends on is domain.ErrClaimHasOthers.
	UpdateClaim(ctx context.Context, input UpdateClaimInput) (*domain.Content, error)
	// DeleteClaim deletes an owned claim, or with KeepAnonymous hands it to the
	// [deleted] sentinel user. A claim with another user's dependency can't be
	// deleted: domain.ErrClaimHasOthers (use KeepAnonymous instead). A dependency is
	// a perspective or plan item on the claim, a child filed under it, or another
	// user's claim that names it as its parent or as a related item.
	DeleteClaim(ctx context.Context, input DeleteClaimInput) error
	// LockedClaimIDs reports which of the given claims another user depends on (isLocked).
	LockedClaimIDs(ctx context.Context, ids []int) (map[int]bool, error)

	// UpdateSourceData refreshes an existing content item's metadata from its source.
	// viewerID must be able to see the row (0 for anonymous); a row they can't see
	// is domain.ErrNotFound.
	UpdateSourceData(ctx context.Context, contentID, viewerID int) (*domain.Content, error)

	// YouTubeTrending returns one page of YouTube's most-popular chart for a
	// region (ISO 3166-1 alpha-2, e.g. "US"). Served from the backend cache, so
	// Discover visitors share one API call per page per TTL.
	YouTubeTrending(ctx context.Context, regionCode, pageToken string) (*TrendingPage, error)

	// SearchMovies returns one page of TMDB title search results for the Discover
	// page's Movies source. The query is trimmed and must be 1-100 characters;
	// page 0 means 1 and must otherwise be 1-500. Served from the backend cache.
	SearchMovies(ctx context.Context, query string, page int) (*MovieSearchPage, error)

	// TrendingMovies returns one page of TMDB's trending movies for the Discover
	// page. The window defaults to WEEK; page 0 means 1, otherwise 1-500. Served
	// from the backend cache.
	TrendingMovies(ctx context.Context, window domain.TrendingWindow, page int) (*MovieSearchPage, error)

	// CreateFromBook creates BOOK content from an Open Library work URL or a
	// bare ISBN-10/13, attributed to the given user. If the work already
	// exists, returns the existing content along with ErrAlreadyExists.
	CreateFromBook(ctx context.Context, rawURLOrISBN string, userID int) (*domain.Content, error)

	// SearchBooks returns one page of Open Library work search results for the
	// Discover page's Books source. The query is trimmed and must be 1-100
	// characters; page 0 means 1 and must otherwise be 1-500.
	SearchBooks(ctx context.Context, query string, page int) (*BookSearchPage, error)

	// TrendingBooks returns one page of Open Library's trending books for the
	// Discover page. The window defaults to WEEK; page 0 means 1, otherwise
	// 1-500. Served from the backend cache.
	TrendingBooks(ctx context.Context, window domain.TrendingWindow, page int) (*BookSearchPage, error)

	// ResolveBookISBN resolves an ISBN-10/13 to its Open Library work without
	// writing, for the ISBN tab's preview-before-add. Returns ErrNotFound when
	// Open Library has no record for the ISBN.
	ResolveBookISBN(ctx context.Context, isbn string) (*BookSearchResult, error)

	// CreateFromWebPage saves a webpage, attributed to userID. A site-root URL is
	// refused (ErrInvalidInput; use CreateFromWebsite). If the URL is already saved,
	// returns that row with ErrAlreadyExists and ignores roles and parent.
	CreateFromWebPage(ctx context.Context, in CreateWebPageInput, userID int) (*domain.Content, error)

	// CreateFromWebsite saves the website that rawURL belongs to, stored under its
	// root URL. If it is already saved, returns that row with ErrAlreadyExists.
	CreateFromWebsite(ctx context.Context, rawURL string, userID int) (*domain.Content, error)

	// PreviewWebPage reads a page's metadata for the Add dialog's import preview.
	// It never writes.
	PreviewWebPage(ctx context.Context, rawURL string) (*WebPagePreview, error)
}
