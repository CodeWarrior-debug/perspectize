package repositories

import (
	"context"
	"time"

	"github.com/CodeWarrior-debug/perspectize/backend/internal/core/domain"
)

// ImportSourceUpdate is the listing state written back onto a source. Nil
// pointer fields are left unchanged.
type ImportSourceUpdate struct {
	Status       domain.ImportSourceStatus
	StatusDetail *string
	Title        *string
	URL          *string
	ItemCount    *int
	FetchedAt    *time.Time
}

// ImportJobRepository persists imports, their sources and their staged items.
// Every method states its statement count; the query-count tests pin it.
type ImportJobRepository interface {
	// CreateJob inserts the job and all its sources (2 statements) and returns
	// them with ids. domain.ErrNotFound when the creating user is missing.
	CreateJob(ctx context.Context, job *domain.ImportJob) (*domain.ImportJob, error)

	// ListJobs returns every job, newest first, with its sources (2 queries).
	// Closed jobs are left out unless includeClosed.
	ListJobs(ctx context.Context, includeClosed bool) ([]*domain.ImportJob, error)

	// GetJobState returns one job without its sources (1 query), or domain.ErrNotFound.
	GetJobState(ctx context.Context, id int) (*domain.ImportJob, error)

	// SetClosed closes a job (at) or reopens it (nil) (1 statement); domain.ErrNotFound for an unknown id.
	SetClosed(ctx context.Context, id int, at *time.Time) error

	// SetExcluded marks (true) or unmarks rows of jobID among ids "don't
	// import", skipping rows queued or imported and rows already in that
	// state, and returns the ids it changed (1 statement; 0 for empty ids).
	SetExcluded(ctx context.Context, jobID int, ids []int, excluded bool) ([]int, error)

	// GetJob returns one job with its sources (2 queries), or domain.ErrNotFound.
	GetJob(ctx context.Context, id int) (*domain.ImportJob, error)

	// GetJobsByIDs returns the jobs among ids without their sources (1 statement
	// for any number of ids; 0 for empty ids). Unknown ids are absent.
	GetJobsByIDs(ctx context.Context, ids []int) (map[int]*domain.ImportJob, error)

	// UpdateJobDescription sets the description of jobID when userID created it
	// and it isn't closed, and returns the job without its sources (1 statement).
	// domain.ErrNotFound when no row matched: the caller reads the job to tell
	// not-found, someone else's, and closed apart.
	UpdateJobDescription(ctx context.Context, jobID, userID int, description string) (*domain.ImportJob, error)

	// AddSources inserts sources onto an existing job in one multi-row
	// statement and returns them with ids (1 statement; 0 for empty sources).
	// domain.ErrNotFound when the job doesn't exist.
	AddSources(ctx context.Context, jobID int, sources []*domain.ImportSource) ([]*domain.ImportSource, error)

	// UpdateSource writes listing progress onto a source (1 statement).
	UpdateSource(ctx context.Context, sourceID int, update ImportSourceUpdate) error

	// UpsertItems stages a batch of candidates in one statement. A candidate
	// already staged for the same source keeps its import outcome; its title,
	// stats and details are refreshed. Empty input issues nothing.
	UpsertItems(ctx context.Context, items []*domain.ImportItemWithDetails) error

	// SetItemLabels sets labels on the rows of sourceID named by external id,
	// and on the webpage content at those rows' URLs (1 statement). An empty
	// list removes the labels. Ids with no row are returned as unknown.
	SetItemLabels(ctx context.Context, sourceID int, items []domain.ItemLabels) (domain.SetLabelsResult, error)

	// ListItems returns every staged row of a job in listing order, each with
	// InLibrary and ContentID resolved by URL (1 query). Details are not loaded.
	ListItems(ctx context.Context, jobID int) ([]*domain.ImportItem, error)

	// GetItemsByIDs returns the rows of jobID among ids, with InLibrary resolved
	// (1 query; 0 for empty ids). Ids from other jobs are absent.
	GetItemsByIDs(ctx context.Context, jobID int, ids []int) ([]*domain.ImportItem, error)

	// GetItemWithDetails returns one row and its detail payload (1 query), or
	// domain.ErrNotFound.
	GetItemWithDetails(ctx context.Context, itemID int) (*domain.ImportItemWithDetails, error)

	// GetItemDetailsByIDs returns the detail payloads of the rows of jobID among
	// ids, keyed by row id (1 query for any number of ids; 0 for empty ids).
	// Ids from other jobs and unknown ids are absent.
	GetItemDetailsByIDs(ctx context.Context, jobID int, ids []int) (map[int]*domain.ImportItemDetails, error)

	// MarkQueued sets import_status to QUEUED on the rows of jobID among ids
	// that aren't excluded and have never been imported or last failed, and returns the ids it
	// changed (1 statement; 0 for empty ids).
	MarkQueued(ctx context.Context, jobID int, ids []int) ([]int, error)

	// RecordOutcome stores the result of importing one row (1 statement).
	RecordOutcome(ctx context.Context, itemID int, status domain.ImportItemStatus, errMsg *string, contentID *int) error

	// FailQueuedItems marks the rows of jobID among ids that are still QUEUED as
	// failed with detail, for rows a batch's time ran out before it reached
	// (1 statement; 0 for empty ids). Rows with any other status, and rows of
	// other jobs, are left alone. Returns how many it changed.
	FailQueuedItems(ctx context.Context, jobID int, ids []int, detail string) (int, error)

	// FailInterrupted marks sources still LISTING and rows still QUEUED as
	// failed, for work a restart cut short (2 statements). Returns how many of
	// each it changed.
	FailInterrupted(ctx context.Context, detail string) (sources int, items int, err error)

	// CountPendingRequests counts userID's jobs still REQUESTED (1 query).
	CountPendingRequests(ctx context.Context, userID int) (int, error)

	// ReviewJob sets a REQUESTED job to status (APPROVED or DECLINED) with an
	// optional note. Approving also moves its WAITING sources to LISTING
	// (2 statements; 1 for a decline). domain.ErrNotFound when the job isn't
	// REQUESTED any more, including when another admin reviewed it first.
	ReviewJob(ctx context.Context, jobID int, status domain.ImportRequestStatus, note *string, at time.Time) error

	// ReassignByUser moves the creator of every job from fromUserID to
	// toUserID, used when a user is deleted (1 statement).
	ReassignByUser(ctx context.Context, fromUserID, toUserID int) error
}
