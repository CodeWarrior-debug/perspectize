package domain

import (
	"encoding/json"
	"time"
)

// ImportSourceType is where an import source's candidates come from.
type ImportSourceType string

const (
	// ImportSourceYouTubeChannel lists a channel's uploads; items become YOUTUBE_VIDEO content.
	ImportSourceYouTubeChannel ImportSourceType = "YOUTUBE_CHANNEL"
	// ImportSourceTMDBPerson lists a person's filmography; items become MOVIE content.
	ImportSourceTMDBPerson ImportSourceType = "TMDB_PERSON"
	// ImportSourceCandidateFile is a file of candidates an admin supplies; rows
	// become WEB_PAGE content and nothing is listed from an outside API.
	ImportSourceCandidateFile ImportSourceType = "CANDIDATE_FILE"
)

// DestinationType is the content type every item of this source becomes.
func (t ImportSourceType) DestinationType() ContentType {
	switch t {
	case ImportSourceTMDBPerson:
		return ContentTypeMovie
	case ImportSourceCandidateFile:
		return ContentTypeWebPage
	default:
		return ContentTypeYouTubeVideo
	}
}

// Valid reports whether t is a known source type.
func (t ImportSourceType) Valid() bool {
	return t == ImportSourceYouTubeChannel || t == ImportSourceTMDBPerson || t == ImportSourceCandidateFile
}

// ImportPersonRole narrows a TMDB person source to one kind of credit.
type ImportPersonRole string

const (
	ImportPersonRoleDirector ImportPersonRole = "DIRECTOR"
	ImportPersonRoleCast     ImportPersonRole = "CAST"
)

// ImportSourceStatus is how far listing a source has got.
type ImportSourceStatus string

const (
	// ImportSourceStatusWaiting is a source of a request nobody has approved yet: nothing is listed.
	ImportSourceStatusWaiting ImportSourceStatus = "WAITING"
	ImportSourceStatusListing ImportSourceStatus = "LISTING"
	ImportSourceStatusReady   ImportSourceStatus = "READY"
	ImportSourceStatusFailed  ImportSourceStatus = "FAILED"
)

// ImportRequestStatus is whether an import may spend API quota. An admin's
// import is approved when created; anyone else's waits for an admin.
type ImportRequestStatus string

const (
	ImportRequestStatusRequested ImportRequestStatus = "REQUESTED"
	ImportRequestStatusApproved  ImportRequestStatus = "APPROVED"
	ImportRequestStatusDeclined  ImportRequestStatus = "DECLINED"
)

// ImportItemKind tells a channel's long-form videos, Shorts and livestreams
// apart (people include or exclude them as a group), and marks movies.
type ImportItemKind string

const (
	ImportItemKindVideo ImportItemKind = "VIDEO"
	ImportItemKindShort ImportItemKind = "SHORT"
	ImportItemKindLive  ImportItemKind = "LIVE"
	ImportItemKindMovie ImportItemKind = "MOVIE"
	ImportItemKindPage  ImportItemKind = "PAGE"
)

// ImportItemStatus is the outcome of importing one candidate. A nil status on
// an item means nobody has asked to import it.
type ImportItemStatus string

const (
	ImportItemStatusQueued   ImportItemStatus = "QUEUED"
	ImportItemStatusImported ImportItemStatus = "IMPORTED"
	// ImportItemStatusSkipped means the content already existed, so nothing new was created.
	ImportItemStatusSkipped ImportItemStatus = "SKIPPED"
	ImportItemStatusFailed  ImportItemStatus = "FAILED"
)

// MaxImportSourcesPerJob bounds how many sources one import can list at once.
const MaxImportSourcesPerJob = 10

// MaxImportItemsPerRequest bounds how many rows a non-admin may import in one
// importItems call ("select up to 1,000 at a time").
const MaxImportItemsPerRequest = 1000

// MaxAdminImportItemsPerRequest is an admin's bound: a whole channel listing
// (the YouTube lister stops at 5,000 videos).
const MaxAdminImportItemsPerRequest = 5000

// MaxPendingImportRequests bounds how many unreviewed requests one person may
// have open. Resolving a request's sources costs a little API quota, and an
// admin has to read each one.
const MaxPendingImportRequests = 3

// MaxImportJobDescriptionChars bounds an import's description after it is
// sanitized (the stored text, in characters).
const MaxImportJobDescriptionChars = 20000

// ImportJob is a named import: one or more sources whose candidates share one staging sheet.
type ImportJob struct {
	ID     int
	UserID int // creator (the requester, for a request)
	Name   string
	// Description says what the request is for. Only the requester writes it; it is not a comment thread.
	Description   *string
	RequestStatus ImportRequestStatus
	ReviewNote    *string // the admin's reason, when declined (optional on approve)
	ReviewedAt    *time.Time
	// ClosedAt is set when an admin closes the import: hidden from non-admins, read-only.
	ClosedAt  *time.Time
	Sources   []*ImportSource
	CreatedAt time.Time
	UpdatedAt time.Time
}

// ImportSource is one channel or filmography inside an import.
type ImportSource struct {
	ID              int
	JobID           int
	SourceType      ImportSourceType
	SourceRef       string // what was entered: channel id/handle, TMDB person id
	Title           *string
	URL             *string
	Role            *ImportPersonRole
	DestinationType ContentType
	Status          ImportSourceStatus
	StatusDetail    *string
	ItemCount       int
	FetchedAt       *time.Time
	CreatedAt       time.Time
	UpdatedAt       time.Time
}

// ImportItem is one candidate row of the staging sheet: its workflow state
// as fields, and what someone needs to decide whether to import it as Facts.
type ImportItem struct {
	ID              int
	JobID           int
	SourceID        int
	ExternalID      string
	DestinationType ContentType
	CanonicalURL    string
	Title           string
	Facts           ImportFacts
	Position        int
	// Excluded is the shared "don't import" mark: such a row can't be queued.
	Excluded       bool
	StatsFetchedAt time.Time
	ImportStatus   *ImportItemStatus
	ImportError    *string
	ImportedAt     *time.Time
	// ContentID is the content the item became, or the existing content with
	// the same URL (so already-imported rows link to it even if added by hand).
	ContentID *int
	// InLibrary is true when content with CanonicalURL exists. Computed at read time.
	InLibrary bool
}

// ImportFacts are a row's decision facts, stored as one JSONB object and
// shown as sheet columns named after the keys. A key means the same thing for
// every content type (a video's and a film's length are both durationSeconds),
// so a new type reuses keys before adding any. A missing key is unknown, never
// 0: a nil field is omitted, never sent as zero.
type ImportFacts struct {
	Kind            ImportItemKind `json:"kind,omitempty"`
	Summary         *string        `json:"summary,omitempty"` // first meaningful description line
	PublishedAt     *time.Time     `json:"publishedAt,omitempty"`
	DurationSeconds *int           `json:"durationSeconds,omitempty"`
	ViewCount       *int64         `json:"viewCount,omitempty"`
	LikeCount       *int64         `json:"likeCount,omitempty"` // nil when the channel hides likes
	CommentCount    *int64         `json:"commentCount,omitempty"`
	Rating          *float64       `json:"rating,omitempty"` // 0-10
	RatingCount     *int           `json:"ratingCount,omitempty"`
	RatingSource    *string        `json:"ratingSource,omitempty"` // whose rating, e.g. "TMDB"
	ChapterCount    *int           `json:"chapterCount,omitempty"`
	HasCaptions     *bool          `json:"hasCaptions,omitempty"`
	Genres          []string       `json:"genres,omitempty"`
	TopCast         []string       `json:"topCast,omitempty"`    // up to 3 top-billed names
	Popularity      *float64       `json:"popularity,omitempty"` // TMDB's daily popularity score
	ReviewCount     *int           `json:"reviewCount,omitempty"`
	Revenue         *int64         `json:"revenue,omitempty"` // box office takings, USD
	Budget          *int64         `json:"budget,omitempty"`  // production budget, USD
	ThumbnailURL    *string        `json:"thumbnailUrl,omitempty"`
	WebPageRoles    []string       `json:"webPageRoles,omitempty"` // what a page is, e.g. "BLOG_POST"
	WordCount       *int           `json:"wordCount,omitempty"`
	Labels          []string       `json:"labels,omitempty"` // the source author's own labels
}

// ImportItemDetails is the detail-panel payload, stored as JSONB and fetched lazily.
type ImportItemDetails struct {
	Description string          `json:"description,omitempty"`
	Tags        []string        `json:"tags,omitempty"`
	Chapters    []ImportChapter `json:"chapters,omitempty"`
	Links       []string        `json:"links,omitempty"` // outbound link domains, e.g. "gty.org"
	People      []ImportPerson  `json:"people,omitempty"`
	Genres      []string        `json:"genres,omitempty"`
	Language    string          `json:"language,omitempty"`
	Category    string          `json:"category,omitempty"`
	// Extra carries source-specific fields that have no column yet.
	Extra json.RawMessage `json:"extra,omitempty"`
}

// ImportChapter is one chapter marker parsed from a description.
type ImportChapter struct {
	StartSeconds int    `json:"startSeconds"`
	Title        string `json:"title"`
}

// ImportPerson is a credited person (director, cast member) on a movie candidate.
type ImportPerson struct {
	Name string `json:"name"`
	Role string `json:"role"`
}

// ImportItemWithDetails pairs a row with its detail payload.
type ImportItemWithDetails struct {
	Item    ImportItem
	Details ImportItemDetails
}

// CreateImportSourceInput is one source to list in a new import.
type CreateImportSourceInput struct {
	SourceType ImportSourceType
	Ref        string
	Role       *ImportPersonRole
}

// CreateImportJobInput is what someone supplies to start an import (or request one).
// A name and either a description or at least one source are required.
type CreateImportJobInput struct {
	Name        string
	Description *string
	Sources     []CreateImportSourceInput
}

// MaxStagedFileItems bounds how many rows one staged file may hold.
const MaxStagedFileItems = 5000

// StageImportFileItem is one candidate row of a file an admin stages.
type StageImportFileItem struct {
	ExternalID string // at most 64 characters, unique in the file
	URL        string
	Title      string
	Position   int // 0 = newest
	Facts      ImportFacts
	Details    ImportItemDetails
}

// StageImportFileInput is a whole candidates file. WebsiteURL, when set, is the
// site every row must be on and the one the rows are filed under.
type StageImportFileInput struct {
	Name        string
	SourceTitle *string
	WebsiteURL  *string
	Items       []StageImportFileItem
}

// ImportBatchResult reports what an importItems call did with the requested rows.
type ImportBatchResult struct {
	// Queued rows will be imported in the background.
	Queued int
	// AlreadyInLibrary rows had matching content, so they were not queued.
	AlreadyInLibrary int
	// AlreadyQueued rows were already queued or imported by an earlier call.
	AlreadyQueued int
	// NotFound ids were not rows of this import.
	NotFound int
	// Excluded rows are marked "don't import", so they were not queued.
	Excluded int
}

// ImportProgress is a live count of an import's running batch(es), kept in
// memory while rows import and pushed to subscribers. Done counts every
// finished row (imported + skipped + failed).
type ImportProgress struct {
	JobID    int
	Total    int
	Done     int
	Imported int
	Skipped  int
	Failed   int
	// Running is true while any batch of this import is still importing.
	Running   bool
	UpdatedAt time.Time
}

// ImportSourceListingProgress is how far one source's listing has got. Staged
// counts rows upserted so far; Batches counts the batches they came in.
type ImportSourceListingProgress struct {
	SourceID int
	Staged   int
	Batches  int
	Status   ImportSourceStatus
}

// ImportListingProgress is a live view of an import's sources being listed,
// kept in memory and pushed to admins while the sheet is still filling.
type ImportListingProgress struct {
	JobID int
	// Sources are ordered by SourceID.
	Sources []ImportSourceListingProgress
	// Listing is true while any source is still LISTING.
	Listing   bool
	UpdatedAt time.Time
}
