package services_test

import (
	"context"
	"errors"
	"fmt"
	"sort"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/CodeWarrior-debug/perspectize/backend/internal/core/domain"
	"github.com/CodeWarrior-debug/perspectize/backend/internal/core/ports/repositories"
	portservices "github.com/CodeWarrior-debug/perspectize/backend/internal/core/ports/services"
	"github.com/CodeWarrior-debug/perspectize/backend/internal/core/services"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// --- in-memory fakes ----------------------------------------------------------

// fakeImportRepo is an in-memory repositories.ImportJobRepository. libraryURLs
// stands in for the content table's URLs (the "in library" join).
type fakeImportRepo struct {
	mu          sync.Mutex
	jobs        map[int]*domain.ImportJob
	items       map[int]*domain.ImportItemWithDetails
	libraryURLs map[string]int
	nextID      int
	upsertErr   error
	updates     []repositories.ImportSourceUpdate
	// recordErr is returned by RecordOutcome before it changes anything.
	recordErr error
	// failQueuedErr is returned by FailQueuedItems before it changes anything.
	failQueuedErr error
	// failQueuedCalls counts FailQueuedItems calls, including the ones that fail.
	failQueuedCalls int
	// getJobCalls and detailsCalls count GetJob and GetItemDetailsByIDs calls.
	getJobCalls, detailsCalls int
	labelCalls, labelSource   int
	labelItems                []domain.ItemLabels
	// detailsErr is returned by GetItemDetailsByIDs.
	detailsErr error
}

var _ repositories.ImportJobRepository = (*fakeImportRepo)(nil)

func newFakeImportRepo() *fakeImportRepo {
	return &fakeImportRepo{jobs: map[int]*domain.ImportJob{}, items: map[int]*domain.ImportItemWithDetails{}, libraryURLs: map[string]int{}}
}

func (r *fakeImportRepo) id() int { r.nextID++; return r.nextID }

func (r *fakeImportRepo) SetItemLabels(_ context.Context, sourceID int, items []domain.ItemLabels) (domain.SetLabelsResult, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	r.labelCalls++
	r.labelSource, r.labelItems = sourceID, items
	return domain.SetLabelsResult{ItemsUpdated: len(items)}, nil
}

func (r *fakeImportRepo) CreateJob(_ context.Context, job *domain.ImportJob) (*domain.ImportJob, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	cp := *job
	cp.ID = r.id()
	cp.Sources = nil
	for _, s := range job.Sources {
		sc := *s
		sc.ID, sc.JobID = r.id(), cp.ID
		cp.Sources = append(cp.Sources, &sc)
	}
	r.jobs[cp.ID] = &cp
	return &cp, nil
}

func (r *fakeImportRepo) ListJobs(_ context.Context, includeClosed bool) ([]*domain.ImportJob, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	out := []*domain.ImportJob{}
	for _, j := range r.jobs {
		if j.ClosedAt == nil || includeClosed {
			out = append(out, j)
		}
	}
	return out, nil
}

func (r *fakeImportRepo) GetJobState(ctx context.Context, id int) (*domain.ImportJob, error) {
	j, err := r.GetJob(ctx, id)
	r.mu.Lock()
	r.getJobCalls-- // the state read is its own statement, not a read of the sources
	r.mu.Unlock()
	if err != nil {
		return nil, err
	}
	cp := *j
	cp.Sources = nil
	return &cp, nil
}

func (r *fakeImportRepo) SetClosed(_ context.Context, id int, at *time.Time) error {
	r.mu.Lock()
	defer r.mu.Unlock()
	j, ok := r.jobs[id]
	if !ok {
		return domain.ErrNotFound
	}
	j.ClosedAt = at
	return nil
}

func (r *fakeImportRepo) SetExcluded(_ context.Context, jobID int, ids []int, excluded bool) ([]int, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	out := []int{}
	for _, id := range ids {
		it, ok := r.items[id]
		if !ok || it.Item.JobID != jobID || it.Item.Excluded == excluded {
			continue
		}
		if st := it.Item.ImportStatus; st != nil && *st != domain.ImportItemStatusFailed {
			continue
		}
		it.Item.Excluded = excluded
		out = append(out, id)
	}
	return out, nil
}

func (r *fakeImportRepo) GetJob(_ context.Context, id int) (*domain.ImportJob, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	r.getJobCalls++
	if j, ok := r.jobs[id]; ok {
		return j, nil
	}
	return nil, domain.ErrNotFound
}

func (r *fakeImportRepo) GetJobsByIDs(_ context.Context, ids []int) (map[int]*domain.ImportJob, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	out := make(map[int]*domain.ImportJob, len(ids))
	for _, id := range ids {
		if j, ok := r.jobs[id]; ok {
			cp := *j
			cp.Sources = nil
			out[id] = &cp
		}
	}
	return out, nil
}

func (r *fakeImportRepo) CountPendingRequests(_ context.Context, userID int) (int, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	n := 0
	for _, j := range r.jobs {
		if j.UserID == userID && j.RequestStatus == domain.ImportRequestStatusRequested {
			n++
		}
	}
	return n, nil
}

// UpdateJobDescription mirrors the SQL: the row matches only for its owner and while open.
func (r *fakeImportRepo) UpdateJobDescription(_ context.Context, jobID, userID int, description string) (*domain.ImportJob, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	j, ok := r.jobs[jobID]
	if !ok || j.UserID != userID || j.ClosedAt != nil {
		return nil, domain.ErrNotFound
	}
	j.Description = &description
	cp := *j
	cp.Sources = nil
	return &cp, nil
}

func (r *fakeImportRepo) AddSources(_ context.Context, jobID int, sources []*domain.ImportSource) ([]*domain.ImportSource, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	j, ok := r.jobs[jobID]
	if !ok {
		return nil, domain.ErrNotFound
	}
	out := make([]*domain.ImportSource, len(sources))
	for i, s := range sources {
		sc := *s
		sc.ID, sc.JobID = r.id(), jobID
		j.Sources = append(j.Sources, &sc)
		out[i] = &sc
	}
	return out, nil
}

func (r *fakeImportRepo) ReviewJob(_ context.Context, jobID int, status domain.ImportRequestStatus, note *string, at time.Time) error {
	r.mu.Lock()
	defer r.mu.Unlock()
	j, ok := r.jobs[jobID]
	if !ok || j.RequestStatus != domain.ImportRequestStatusRequested {
		return domain.ErrNotFound
	}
	j.RequestStatus, j.ReviewNote, j.ReviewedAt = status, note, &at
	if status == domain.ImportRequestStatusApproved {
		for _, s := range j.Sources {
			if s.Status == domain.ImportSourceStatusWaiting {
				s.Status = domain.ImportSourceStatusListing
			}
		}
	}
	return nil
}

func (r *fakeImportRepo) source(id int) *domain.ImportSource {
	for _, j := range r.jobs {
		for _, s := range j.Sources {
			if s.ID == id {
				return s
			}
		}
	}
	return nil
}

func (r *fakeImportRepo) UpdateSource(_ context.Context, sourceID int, u repositories.ImportSourceUpdate) error {
	r.mu.Lock()
	defer r.mu.Unlock()
	r.updates = append(r.updates, u)
	s := r.source(sourceID)
	if s == nil {
		return domain.ErrNotFound
	}
	s.Status, s.StatusDetail = u.Status, u.StatusDetail
	if u.ItemCount != nil {
		s.ItemCount = *u.ItemCount
	}
	if u.FetchedAt != nil {
		s.FetchedAt = u.FetchedAt
	}
	return nil
}

func (r *fakeImportRepo) UpsertItems(_ context.Context, items []*domain.ImportItemWithDetails) error {
	r.mu.Lock()
	defer r.mu.Unlock()
	if r.upsertErr != nil {
		return r.upsertErr
	}
	for _, it := range items {
		cp := *it
		cp.Item.ID = r.id()
		r.items[cp.Item.ID] = &cp
	}
	return nil
}

func (r *fakeImportRepo) withLibrary(it domain.ImportItem) *domain.ImportItem {
	if id, ok := r.libraryURLs[it.CanonicalURL]; ok {
		it.InLibrary = true
		if it.ContentID == nil {
			it.ContentID = &id
		}
	}
	return &it
}

func (r *fakeImportRepo) ListItems(_ context.Context, jobID int) ([]*domain.ImportItem, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	out := []*domain.ImportItem{}
	for _, it := range r.items {
		if it.Item.JobID == jobID {
			out = append(out, r.withLibrary(it.Item))
		}
	}
	sort.Slice(out, func(i, j int) bool { return out[i].ID < out[j].ID })
	return out, nil
}

func (r *fakeImportRepo) GetItemsByIDs(_ context.Context, jobID int, ids []int) ([]*domain.ImportItem, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	out := []*domain.ImportItem{}
	for _, id := range ids {
		if it, ok := r.items[id]; ok && it.Item.JobID == jobID {
			out = append(out, r.withLibrary(it.Item))
		}
	}
	return out, nil
}

func (r *fakeImportRepo) GetItemWithDetails(_ context.Context, itemID int) (*domain.ImportItemWithDetails, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	if it, ok := r.items[itemID]; ok {
		return it, nil
	}
	return nil, domain.ErrNotFound
}

func (r *fakeImportRepo) GetItemDetailsByIDs(_ context.Context, jobID int, ids []int) (map[int]*domain.ImportItemDetails, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	r.detailsCalls++
	if r.detailsErr != nil {
		return nil, r.detailsErr
	}
	out := make(map[int]*domain.ImportItemDetails, len(ids))
	for _, id := range ids {
		if it, ok := r.items[id]; ok && it.Item.JobID == jobID {
			d := it.Details
			out[id] = &d
		}
	}
	return out, nil
}

func (r *fakeImportRepo) MarkQueued(_ context.Context, jobID int, ids []int) ([]int, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	out := []int{}
	for _, id := range ids {
		it, ok := r.items[id]
		if !ok || it.Item.JobID != jobID || it.Item.Excluded {
			continue
		}
		if st := it.Item.ImportStatus; st == nil || *st == domain.ImportItemStatusFailed {
			q := domain.ImportItemStatusQueued
			it.Item.ImportStatus = &q
			out = append(out, id)
		}
	}
	return out, nil
}

func (r *fakeImportRepo) RecordOutcome(ctx context.Context, itemID int, status domain.ImportItemStatus, errMsg *string, contentID *int) error {
	r.mu.Lock()
	defer r.mu.Unlock()
	if err := ctx.Err(); err != nil {
		return err // a real driver refuses a statement on a finished context
	}
	if r.recordErr != nil {
		return r.recordErr
	}
	it := r.items[itemID]
	it.Item.ImportStatus, it.Item.ImportError = &status, errMsg
	if contentID != nil {
		it.Item.ContentID = contentID
	}
	return nil
}

func (r *fakeImportRepo) FailQueuedItems(ctx context.Context, jobID int, ids []int, detail string) (int, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	r.failQueuedCalls++
	if err := ctx.Err(); err != nil {
		return 0, err // a real driver refuses a statement on a finished context
	}
	if r.failQueuedErr != nil {
		return 0, r.failQueuedErr
	}
	failed := 0
	for _, id := range ids {
		it, ok := r.items[id]
		if !ok || it.Item.JobID != jobID {
			continue
		}
		if st := it.Item.ImportStatus; st != nil && *st == domain.ImportItemStatusQueued {
			f := domain.ImportItemStatusFailed
			it.Item.ImportStatus, it.Item.ImportError = &f, &detail
			failed++
		}
	}
	return failed, nil
}

func (r *fakeImportRepo) failQueuedCallCount() int {
	r.mu.Lock()
	defer r.mu.Unlock()
	return r.failQueuedCalls
}

func (r *fakeImportRepo) FailInterrupted(context.Context, string) (int, int, error) { return 1, 2, nil }
func (r *fakeImportRepo) ReassignByUser(context.Context, int, int) error            { return nil }

// fakeLister resolves any ref to itself and emits the given batches.
type fakeLister struct {
	batches    [][]*domain.ImportItemWithDetails
	listErr    error
	resolveErr error
	gotRole    *domain.ImportPersonRole
	resolves   int
	lists      int
}

func (l *fakeLister) Resolve(_ context.Context, ref string) (*portservices.ResolvedImportSource, error) {
	l.resolves++
	if l.resolveErr != nil {
		return nil, l.resolveErr
	}
	return &portservices.ResolvedImportSource{ID: "id-" + ref, Title: "Title " + ref, URL: "https://example.com/" + ref}, nil
}

func (l *fakeLister) List(_ context.Context, _ portservices.ResolvedImportSource, role *domain.ImportPersonRole, emit portservices.ImportBatchFunc) error {
	l.gotRole = role
	l.lists++
	for _, b := range l.batches {
		if err := emit(b); err != nil {
			return err
		}
	}
	return l.listErr
}

func candidate(ext string, dest domain.ContentType) *domain.ImportItemWithDetails {
	url := "https://www.youtube.com/watch?v=" + ext
	if dest == domain.ContentTypeMovie {
		url = "https://www.themoviedb.org/movie/" + ext
	}
	return &domain.ImportItemWithDetails{Item: domain.ImportItem{ExternalID: ext, DestinationType: dest, CanonicalURL: url, Title: ext, Facts: domain.ImportFacts{Kind: domain.ImportItemKindVideo}}}
}

// fakeCreator records content creation; urls in exists report ErrAlreadyExists, in fail fail.
// It also counts calls in flight (peak keeps the most at once) and, when gate is
// set, holds every call until the gate is closed.
type fakeCreator struct {
	mu       sync.Mutex
	youtube  []string
	movies   []string
	userIDs  []int
	exists   map[string]bool
	fail     map[string]error
	gate     chan struct{} // set before the service runs; never reassigned
	inFlight int
	peak     int
	// holdUntilDone names urls whose create waits for its context to end and
	// then fails with that context's error, as a source API call does when a
	// batch's time runs out. Such a call is counted in flight but never recorded
	// as created. Set before the service runs; never changed.
	holdUntilDone map[string]bool
	// failFirstThenGate names urls whose first create fails at once and whose
	// later creates wait for gate (which must be set), then succeed. Set before
	// the service runs; never changed.
	failFirstThenGate map[string]bool
	calls             map[string]int // creates started per url
}

// errSourceRefused is the error a failFirstThenGate url's first create returns.
var errSourceRefused = errors.New("source refused")

// enter counts the call in flight and holds it as the creator is set to; a
// non-nil error means the call must fail with it.
func (c *fakeCreator) enter(ctx context.Context, url string) error {
	c.mu.Lock()
	c.inFlight++
	c.peak = max(c.peak, c.inFlight)
	if c.calls == nil {
		c.calls = map[string]int{}
	}
	c.calls[url]++
	first := c.calls[url] == 1
	c.mu.Unlock()
	if c.failFirstThenGate[url] {
		if first {
			return errSourceRefused
		}
		<-c.gate
		return nil
	}
	if c.holdUntilDone[url] {
		<-ctx.Done()
		return ctx.Err()
	}
	if c.gate != nil {
		<-c.gate
	}
	return nil
}

func (c *fakeCreator) leave() {
	c.mu.Lock()
	c.inFlight--
	c.mu.Unlock()
}

func (c *fakeCreator) inFlightNow() int {
	c.mu.Lock()
	defer c.mu.Unlock()
	return c.inFlight
}

func (c *fakeCreator) peakInFlight() int {
	c.mu.Lock()
	defer c.mu.Unlock()
	return c.peak
}

func (c *fakeCreator) create(ctx context.Context, url string, userID int, list *[]string) (*domain.Content, error) {
	err := c.enter(ctx, url)
	defer c.leave()
	if err != nil {
		return nil, err
	}
	c.mu.Lock()
	defer c.mu.Unlock()
	*list = append(*list, url)
	c.userIDs = append(c.userIDs, userID)
	if err := c.fail[url]; err != nil {
		return nil, err
	}
	if c.exists[url] {
		return &domain.Content{ID: 900}, domain.ErrAlreadyExists
	}
	return &domain.Content{ID: 100 + len(*list)}, nil
}

func (c *fakeCreator) CreateFromYouTube(ctx context.Context, url string, userID int) (*domain.Content, error) {
	return c.create(ctx, url, userID, &c.youtube)
}

func (c *fakeCreator) CreateFromMovie(ctx context.Context, url string, userID int) (*domain.Content, error) {
	return c.create(ctx, url, userID, &c.movies)
}

func (c *fakeCreator) CreateFromWebPage(context.Context, portservices.CreateWebPageInput, int) (*domain.Content, error) {
	return nil, errors.New("fakeCreator does not create webpages")
}

func (c *fakeCreator) CreateFromWebsite(context.Context, string, int) (*domain.Content, error) {
	return nil, errors.New("fakeCreator does not create websites")
}

var (
	importAdmin = &domain.AuthenticatedUser{ID: 1, Role: domain.UserRoleAdmin}
	importUser  = &domain.AuthenticatedUser{ID: 2, Role: domain.UserRoleDefault}
	inline      = services.WithImportSpawn(func(f func()) { f() })
	fixedNow    = services.WithImportClock(func() time.Time { return time.Date(2026, 10, 27, 0, 0, 0, 0, time.UTC) })
)

// goSpawn runs each spawned func in its own goroutine, counted in wg, so a test
// can have several batches running at once (inline runs them one at a time).
func goSpawn(wg *sync.WaitGroup) services.ImportServiceOption {
	return services.WithImportSpawn(func(f func()) {
		wg.Add(1)
		go func() {
			defer wg.Done()
			f()
		}()
	})
}

// newImportService builds a service that spawns inline on a fixed clock; opts
// apply after those two, so a test can replace either.
func newImportService(repo *fakeImportRepo, yt, tmdb *fakeLister, creator *fakeCreator, opts ...services.ImportServiceOption) *services.ImportService {
	listers := map[domain.ImportSourceType]portservices.ImportSourceLister{}
	if yt != nil {
		listers[domain.ImportSourceYouTubeChannel] = yt
	}
	if tmdb != nil {
		listers[domain.ImportSourceTMDBPerson] = tmdb
	}
	return services.NewImportService(repo, listers, creator, append([]services.ImportServiceOption{inline, fixedNow}, opts...)...)
}

// --- tests --------------------------------------------------------------------

func TestImportService_CreateImportJob_ListsEverySource(t *testing.T) {
	repo := newFakeImportRepo()
	yt := &fakeLister{batches: [][]*domain.ImportItemWithDetails{
		{candidate("a", domain.ContentTypeYouTubeVideo), candidate("b", domain.ContentTypeYouTubeVideo)},
		{candidate("c", domain.ContentTypeYouTubeVideo)},
	}}
	tmdb := &fakeLister{batches: [][]*domain.ImportItemWithDetails{{candidate("27205", domain.ContentTypeMovie)}}}
	svc := newImportService(repo, yt, tmdb, &fakeCreator{})
	director := domain.ImportPersonRoleDirector

	job, err := svc.CreateImportJob(context.Background(), importAdmin, domain.CreateImportJobInput{
		Name: "  Peterson and Nolan ",
		Sources: []domain.CreateImportSourceInput{
			{SourceType: domain.ImportSourceYouTubeChannel, Ref: "@JordanBPeterson"},
			{SourceType: domain.ImportSourceTMDBPerson, Ref: "525", Role: &director},
		},
	})
	require.NoError(t, err)
	assert.Equal(t, "Peterson and Nolan", job.Name)
	require.Len(t, job.Sources, 2)
	assert.Equal(t, "Title @JordanBPeterson", *job.Sources[0].Title)
	assert.Equal(t, domain.ContentTypeMovie, job.Sources[1].DestinationType)
	assert.Equal(t, &director, tmdb.gotRole)

	stored, err := svc.GetImportJob(context.Background(), importUser, job.ID)
	require.NoError(t, err)
	assert.Equal(t, domain.ImportSourceStatusReady, stored.Sources[0].Status)
	assert.Equal(t, 3, stored.Sources[0].ItemCount)
	assert.Equal(t, 1, stored.Sources[1].ItemCount)
	require.NotNil(t, stored.Sources[0].FetchedAt)

	items, err := svc.ListImportItems(context.Background(), job.ID)
	require.NoError(t, err)
	require.Len(t, items, 4)
	for _, it := range items {
		assert.Equal(t, job.ID, it.JobID, "service stamps the job and source on each candidate")
		assert.NotZero(t, it.SourceID)
	}

	// Progress is written after each batch, then the final READY.
	statuses := make([]domain.ImportSourceStatus, len(repo.updates))
	for i, u := range repo.updates {
		statuses[i] = u.Status
	}
	assert.Contains(t, statuses, domain.ImportSourceStatusListing)
}

func TestImportService_CreateImportJob_Validation(t *testing.T) {
	repo := newFakeImportRepo()
	svc := newImportService(repo, &fakeLister{}, nil, &fakeCreator{})
	ctx := context.Background()
	yt := []domain.CreateImportSourceInput{{SourceType: domain.ImportSourceYouTubeChannel, Ref: "@x"}}
	cast := domain.ImportPersonRoleCast
	tooMany := make([]domain.CreateImportSourceInput, domain.MaxImportSourcesPerJob+1)
	for i := range tooMany {
		tooMany[i] = yt[0]
	}

	tests := []struct {
		name  string
		actor *domain.AuthenticatedUser
		input domain.CreateImportJobInput
		want  error
	}{
		{"anonymous", nil, domain.CreateImportJobInput{Name: "x", Sources: yt}, domain.ErrForbidden},
		{"blank name", importAdmin, domain.CreateImportJobInput{Name: "  ", Sources: yt}, domain.ErrInvalidInput},
		{"no sources and no description", importAdmin, domain.CreateImportJobInput{Name: "x"}, domain.ErrInvalidInput},
		{"too many sources", importAdmin, domain.CreateImportJobInput{Name: "x", Sources: tooMany}, domain.ErrInvalidInput},
		{"unknown type", importAdmin, domain.CreateImportJobInput{Name: "x", Sources: []domain.CreateImportSourceInput{{SourceType: "RSS", Ref: "x"}}}, domain.ErrInvalidInput},
		{"type not configured", importAdmin, domain.CreateImportJobInput{Name: "x", Sources: []domain.CreateImportSourceInput{{SourceType: domain.ImportSourceTMDBPerson, Ref: "525"}}}, domain.ErrInvalidInput},
		{"role on a channel", importAdmin, domain.CreateImportJobInput{Name: "x", Sources: []domain.CreateImportSourceInput{{SourceType: domain.ImportSourceYouTubeChannel, Ref: "@x", Role: &cast}}}, domain.ErrInvalidInput},
		{"blank ref", importAdmin, domain.CreateImportJobInput{Name: "x", Sources: []domain.CreateImportSourceInput{{SourceType: domain.ImportSourceYouTubeChannel, Ref: " "}}}, domain.ErrInvalidInput},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			_, err := svc.CreateImportJob(ctx, tt.actor, tt.input)
			assert.ErrorIs(t, err, tt.want)
		})
	}
	assert.Empty(t, repo.jobs, "nothing is saved when validation fails")
}

func TestImportService_CreateImportJob_ResolveFailureSavesNothing(t *testing.T) {
	repo := newFakeImportRepo()
	svc := newImportService(repo, &fakeLister{resolveErr: fmt.Errorf("%w: no channel", domain.ErrNotFound)}, nil, &fakeCreator{})
	_, err := svc.CreateImportJob(context.Background(), importAdmin, domain.CreateImportJobInput{
		Name: "x", Sources: []domain.CreateImportSourceInput{{SourceType: domain.ImportSourceYouTubeChannel, Ref: "@nobody"}},
	})
	assert.ErrorIs(t, err, domain.ErrNotFound)
	assert.Contains(t, err.Error(), "@nobody")
	assert.Empty(t, repo.jobs)
}

func TestImportService_ListingFailureKeepsWhatWasStaged(t *testing.T) {
	repo := newFakeImportRepo()
	yt := &fakeLister{
		batches: [][]*domain.ImportItemWithDetails{{candidate("a", domain.ContentTypeYouTubeVideo)}},
		listErr: fmt.Errorf("%w: status 403", domain.ErrYouTubeAPI),
	}
	svc := newImportService(repo, yt, nil, &fakeCreator{})
	job, err := svc.CreateImportJob(context.Background(), importAdmin, domain.CreateImportJobInput{
		Name: "x", Sources: []domain.CreateImportSourceInput{{SourceType: domain.ImportSourceYouTubeChannel, Ref: "@x"}},
	})
	require.NoError(t, err)
	src := repo.jobs[job.ID].Sources[0]
	assert.Equal(t, domain.ImportSourceStatusFailed, src.Status)
	assert.Equal(t, 1, src.ItemCount)
	require.NotNil(t, src.StatusDetail)
	assert.Equal(t, "Stopped after 1 items: YouTube refused the request (often the daily quota).", *src.StatusDetail)
	assert.NotContains(t, *src.StatusDetail, "403", "upstream detail stays in the logs")
}

func TestImportService_StagingFailureFailsTheSource(t *testing.T) {
	repo := newFakeImportRepo()
	repo.upsertErr = errors.New("db down")
	yt := &fakeLister{batches: [][]*domain.ImportItemWithDetails{{candidate("a", domain.ContentTypeYouTubeVideo)}, {candidate("b", domain.ContentTypeYouTubeVideo)}}}
	svc := newImportService(repo, yt, nil, &fakeCreator{})
	job, err := svc.CreateImportJob(context.Background(), importAdmin, domain.CreateImportJobInput{
		Name: "x", Sources: []domain.CreateImportSourceInput{{SourceType: domain.ImportSourceYouTubeChannel, Ref: "@x"}},
	})
	require.NoError(t, err)
	src := repo.jobs[job.ID].Sources[0]
	assert.Equal(t, domain.ImportSourceStatusFailed, src.Status)
	assert.Equal(t, 0, src.ItemCount)
}

// stageJob creates a job whose YouTube source staged a, b, c and whose TMDB source staged one movie.
func stageJob(t *testing.T, repo *fakeImportRepo, creator *fakeCreator) (*services.ImportService, *domain.ImportJob, map[string]int) {
	t.Helper()
	yt := &fakeLister{batches: [][]*domain.ImportItemWithDetails{{candidate("a", domain.ContentTypeYouTubeVideo), candidate("b", domain.ContentTypeYouTubeVideo), candidate("c", domain.ContentTypeYouTubeVideo)}}}
	tmdb := &fakeLister{batches: [][]*domain.ImportItemWithDetails{{candidate("27205", domain.ContentTypeMovie)}}}
	svc := newImportService(repo, yt, tmdb, creator)
	job, err := svc.CreateImportJob(context.Background(), importAdmin, domain.CreateImportJobInput{
		Name: "x", Sources: []domain.CreateImportSourceInput{
			{SourceType: domain.ImportSourceYouTubeChannel, Ref: "@x"},
			{SourceType: domain.ImportSourceTMDBPerson, Ref: "525"},
		},
	})
	require.NoError(t, err)
	ids := map[string]int{}
	for id, it := range repo.items {
		ids[it.Item.ExternalID] = id
	}
	return svc, job, ids
}

func TestImportService_ImportItems(t *testing.T) {
	repo := newFakeImportRepo()
	creator := &fakeCreator{
		exists: map[string]bool{"https://www.youtube.com/watch?v=b": true},
		fail:   map[string]error{"https://www.youtube.com/watch?v=c": fmt.Errorf("%w: status 403 key=SECRET", domain.ErrYouTubeAPI)},
	}
	svc, job, ids := stageJob(t, repo, creator)
	repo.libraryURLs["https://www.youtube.com/watch?v=in-lib"] = 55
	inLib := candidate("in-lib", domain.ContentTypeYouTubeVideo)
	inLib.Item.JobID, inLib.Item.SourceID = job.ID, job.Sources[0].ID
	require.NoError(t, repo.UpsertItems(context.Background(), []*domain.ImportItemWithDetails{inLib}))
	for id, it := range repo.items {
		ids[it.Item.ExternalID] = id
	}

	res, err := svc.ImportItems(context.Background(), importUser, job.ID,
		[]int{ids["a"], ids["b"], ids["c"], ids["27205"], ids["in-lib"], ids["a"], 99999, -1})
	require.NoError(t, err)
	assert.Equal(t, domain.ImportBatchResult{Queued: 4, AlreadyInLibrary: 1, NotFound: 1}, *res)

	assert.ElementsMatch(t, []string{"https://www.youtube.com/watch?v=a", "https://www.youtube.com/watch?v=b", "https://www.youtube.com/watch?v=c"}, creator.youtube)
	assert.Equal(t, []string{"https://www.themoviedb.org/movie/27205"}, creator.movies, "movie rows go through CreateFromMovie")
	for _, uid := range creator.userIDs {
		assert.Equal(t, importUser.ID, uid, "content is attributed to whoever imported it")
	}

	status := func(ext string) domain.ImportItem { return repo.items[ids[ext]].Item }
	assert.Equal(t, domain.ImportItemStatusImported, *status("a").ImportStatus)
	assert.NotNil(t, status("a").ContentID)
	assert.Equal(t, domain.ImportItemStatusSkipped, *status("b").ImportStatus)
	assert.Equal(t, 900, *status("b").ContentID, "a skipped row links to the existing content")
	assert.Equal(t, domain.ImportItemStatusFailed, *status("c").ImportStatus)
	assert.Equal(t, "The source API refused the request. Try again later.", *status("c").ImportError)
	assert.Nil(t, status("in-lib").ImportStatus, "in-library rows are never queued")

	// A second call: a and b are done, c failed and is retried.
	creator.fail = nil
	res, err = svc.ImportItems(context.Background(), importUser, job.ID, []int{ids["a"], ids["b"], ids["c"]})
	require.NoError(t, err)
	assert.Equal(t, domain.ImportBatchResult{Queued: 1, AlreadyQueued: 2}, *res)
	assert.Equal(t, domain.ImportItemStatusImported, *status("c").ImportStatus)
}

func TestImportService_ImportItemsValidation(t *testing.T) {
	svc := newImportService(newFakeImportRepo(), nil, nil, &fakeCreator{})
	ctx := context.Background()
	_, err := svc.ImportItems(ctx, nil, 1, []int{1})
	assert.ErrorIs(t, err, domain.ErrForbidden)
	_, err = svc.ImportItems(ctx, importUser, 1, []int{0, -3})
	assert.ErrorIs(t, err, domain.ErrInvalidInput)
	tooMany := make([]int, domain.MaxImportItemsPerRequest+1)
	for i := range tooMany {
		tooMany[i] = i + 1
	}
	_, err = svc.ImportItems(ctx, importUser, 1, tooMany)
	assert.ErrorIs(t, err, domain.ErrInvalidInput)
	assert.Contains(t, err.Error(), "select up to 1,000 rows at a time (you picked 1,001)")

	// An admin's cap is a whole channel listing.
	_, err = svc.ImportItems(ctx, importAdmin, 1, tooMany)
	assert.ErrorIs(t, err, domain.ErrNotFound, "1,001 is within an admin's limit, so it gets as far as looking up the import")
	tooManyForAdmin := make([]int, domain.MaxAdminImportItemsPerRequest+1)
	for i := range tooManyForAdmin {
		tooManyForAdmin[i] = i + 1
	}
	_, err = svc.ImportItems(ctx, importAdmin, 1, tooManyForAdmin)
	assert.ErrorIs(t, err, domain.ErrInvalidInput)
}

func TestImportService_ProgressFollowsTheWorkerPool(t *testing.T) {
	repo := newFakeImportRepo()
	yt := &fakeLister{batches: [][]*domain.ImportItemWithDetails{{
		candidate("a", domain.ContentTypeYouTubeVideo), candidate("b", domain.ContentTypeYouTubeVideo),
		candidate("c", domain.ContentTypeYouTubeVideo), candidate("d", domain.ContentTypeYouTubeVideo),
	}}}
	creator := &fakeCreator{
		exists: map[string]bool{"https://www.youtube.com/watch?v=b": true},
		fail:   map[string]error{"https://www.youtube.com/watch?v=c": fmt.Errorf("%w: gone", domain.ErrNotFound)},
	}
	// Spawned work runs in a goroutine here, as in production, so the
	// subscriber sees the run start, progress and finish.
	release := make(chan struct{})
	spawn := services.WithImportSpawn(func(f func()) { go func() { <-release; f() }() })
	svc := services.NewImportService(repo, map[domain.ImportSourceType]portservices.ImportSourceLister{domain.ImportSourceYouTubeChannel: yt},
		creator, spawn, fixedNow, services.WithImportProgressInterval(5*time.Millisecond))
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()

	job, err := svc.CreateImportJob(ctx, importAdmin, domain.CreateImportJobInput{
		Name: "x", Sources: []domain.CreateImportSourceInput{{SourceType: domain.ImportSourceYouTubeChannel, Ref: "@x"}},
	})
	require.NoError(t, err)
	release <- struct{}{} // run the listing
	require.Eventually(t, func() bool {
		items, _ := svc.ListImportItems(ctx, job.ID)
		return len(items) == 4
	}, 2*time.Second, 5*time.Millisecond)
	items, err := svc.ListImportItems(ctx, job.ID)
	require.NoError(t, err)

	_, err = svc.SubscribeImportProgress(ctx, nil, job.ID)
	assert.ErrorIs(t, err, domain.ErrForbidden)
	_, err = svc.SubscribeImportProgress(ctx, importUser, 999)
	assert.ErrorIs(t, err, domain.ErrNotFound)

	ch, err := svc.SubscribeImportProgress(ctx, importUser, job.ID)
	require.NoError(t, err)
	assert.False(t, (<-ch).Running, "nothing importing yet")

	ids := []int{items[0].ID, items[1].ID, items[2].ID, items[3].ID}
	_, err = svc.ImportItems(ctx, importUser, job.ID, ids)
	require.NoError(t, err)
	started := <-ch
	assert.True(t, started.Running, "the batch is counted in before importItems returns")
	assert.Equal(t, 4, started.Total)

	release <- struct{}{} // run the import
	var last domain.ImportProgress
	for p := range ch {
		last = p
		if !p.Running {
			break
		}
	}
	assert.Equal(t, domain.ImportProgress{JobID: job.ID, Total: 4, Done: 4, Imported: 2, Skipped: 1, Failed: 1},
		domain.ImportProgress{JobID: last.JobID, Total: last.Total, Done: last.Done, Imported: last.Imported, Skipped: last.Skipped, Failed: last.Failed})
}

func TestImportService_ImportWorkersStopOnShutdown(t *testing.T) {
	repo := newFakeImportRepo()
	creator := &fakeCreator{}
	bg, cancel := context.WithCancel(context.Background())
	cancel()
	yt := &fakeLister{}
	svc := services.NewImportService(repo, map[domain.ImportSourceType]portservices.ImportSourceLister{domain.ImportSourceYouTubeChannel: yt},
		creator, inline, services.WithImportBackground(bg))
	job, err := svc.CreateImportJob(context.Background(), importAdmin, domain.CreateImportJobInput{
		Name: "x", Sources: []domain.CreateImportSourceInput{{SourceType: domain.ImportSourceYouTubeChannel, Ref: "@x"}},
	})
	require.NoError(t, err)
	c := candidate("a", domain.ContentTypeYouTubeVideo)
	c.Item.JobID, c.Item.SourceID = job.ID, job.Sources[0].ID
	require.NoError(t, repo.UpsertItems(context.Background(), []*domain.ImportItemWithDetails{c}))
	var id int
	for k := range repo.items {
		id = k
	}

	res, err := svc.ImportItems(context.Background(), importUser, job.ID, []int{id})
	require.NoError(t, err)
	assert.Equal(t, 1, res.Queued)
	assert.Empty(t, creator.youtube, "nothing is imported once the server is shutting down")
	assert.Equal(t, domain.ImportItemStatusQueued, *repo.items[id].Item.ImportStatus, "left queued for RecoverInterrupted")
}

func TestImportService_Reads(t *testing.T) {
	repo := newFakeImportRepo()
	svc, job, ids := stageJob(t, repo, &fakeCreator{})
	ctx := context.Background()

	jobs, err := svc.ListImportJobs(ctx, importUser, false)
	require.NoError(t, err)
	assert.Len(t, jobs, 1)

	got, err := svc.GetImportJob(ctx, importUser, 424242)
	require.NoError(t, err)
	assert.Nil(t, got, "unknown import is (nil, nil)")
	got, err = svc.GetImportJob(ctx, importUser, 0)
	require.NoError(t, err)
	assert.Nil(t, got)

	none, err := svc.ListImportItems(ctx, 0)
	require.NoError(t, err)
	assert.Empty(t, none)
	items, err := svc.ListImportItems(ctx, job.ID)
	require.NoError(t, err)
	assert.Len(t, items, 4)

	d, err := svc.GetImportItemDetails(ctx, ids["a"])
	require.NoError(t, err)
	assert.Equal(t, "a", d.Item.ExternalID)
	d, err = svc.GetImportItemDetails(ctx, 424242)
	require.NoError(t, err)
	assert.Nil(t, d)

	require.NoError(t, svc.RecoverInterrupted(ctx))
}

// reassignRecordingImportRepo records ReassignByUser calls on top of the fake.
type reassignRecordingImportRepo struct {
	*fakeImportRepo
	calls *[]string
	err   error
}

func (r reassignRecordingImportRepo) ReassignByUser(_ context.Context, from, to int) error {
	*r.calls = append(*r.calls, fmt.Sprintf("imports.reassign %d->%d", from, to))
	return r.err
}

func TestDelete_ReassignsImportJobsBeforeDeletingTheUser(t *testing.T) {
	for _, tt := range []struct {
		name    string
		err     error
		wantErr bool
	}{{"success", nil, false}, {"failure stops the delete", errors.New("db down"), true}} {
		t.Run(tt.name, func(t *testing.T) {
			var calls []string
			repo := &mockUserRepository{
				getByIDFn: func(context.Context, int) (*domain.User, error) {
					return &domain.User{ID: 2, Username: "testuser", Role: domain.UserRoleDefault}, nil
				},
				getByUsernameFn: func(context.Context, string) (*domain.User, error) {
					return &domain.User{ID: 1, Username: domain.DeletedUserUsername, Role: domain.UserRoleSentinel}, nil
				},
				deleteFn: func(context.Context, int) error { calls = append(calls, "user.delete"); return nil },
			}
			imports := reassignRecordingImportRepo{fakeImportRepo: newFakeImportRepo(), calls: &calls, err: tt.err}
			svc := services.NewUserService(repo, &mockContentRepoForUser{}, &mockPerspectiveRepoForUser{},
				&mockUserTodoRepo{}, &mockUserTodoListRepo{}, &mockTodoActionRepo{}, services.WithImportJobRepository(imports))

			err := svc.Delete(context.Background(), testAdmin, 2)
			if tt.wantErr {
				require.Error(t, err)
				assert.Equal(t, []string{"imports.reassign 2->1"}, calls)
				return
			}
			require.NoError(t, err)
			assert.Equal(t, []string{"imports.reassign 2->1", "user.delete"}, calls)
		})
	}
}

func TestImportService_RequestWaitsForAnAdmin(t *testing.T) {
	repo := newFakeImportRepo()
	yt := &fakeLister{batches: [][]*domain.ImportItemWithDetails{{candidate("a", domain.ContentTypeYouTubeVideo)}}}
	svc := newImportService(repo, yt, nil, &fakeCreator{})
	ctx := context.Background()
	input := domain.CreateImportJobInput{Name: "Gaither", Sources: []domain.CreateImportSourceInput{{SourceType: domain.ImportSourceYouTubeChannel, Ref: "@GaitherMusic"}}}

	job, err := svc.CreateImportJob(ctx, importUser, input)
	require.NoError(t, err)
	assert.Equal(t, domain.ImportRequestStatusRequested, job.RequestStatus)
	assert.Equal(t, domain.ImportSourceStatusWaiting, job.Sources[0].Status)
	assert.Equal(t, "Title @GaitherMusic", *job.Sources[0].Title, "resolved up front, so the admin sees what was asked for")
	assert.Equal(t, 0, yt.lists, "a request spends no listing quota")
	items, err := svc.ListImportItems(ctx, job.ID)
	require.NoError(t, err)
	assert.Empty(t, items)

	// An admin's own import is approved and lists at once.
	own, err := svc.CreateImportJob(ctx, importAdmin, input)
	require.NoError(t, err)
	assert.Equal(t, domain.ImportRequestStatusApproved, own.RequestStatus)
	assert.Equal(t, 1, yt.lists)
}

func TestImportService_PendingRequestsAreCapped(t *testing.T) {
	repo := newFakeImportRepo()
	svc := newImportService(repo, &fakeLister{}, nil, &fakeCreator{})
	ctx := context.Background()
	input := domain.CreateImportJobInput{Name: "x", Sources: []domain.CreateImportSourceInput{{SourceType: domain.ImportSourceYouTubeChannel, Ref: "@x"}}}
	for range domain.MaxPendingImportRequests {
		_, err := svc.CreateImportJob(ctx, importUser, input)
		require.NoError(t, err)
	}
	_, err := svc.CreateImportJob(ctx, importUser, input)
	assert.ErrorIs(t, err, domain.ErrInvalidInput)
	assert.Len(t, repo.jobs, domain.MaxPendingImportRequests)

	other := &domain.AuthenticatedUser{ID: 3, Role: domain.UserRoleDefault}
	_, err = svc.CreateImportJob(ctx, other, input)
	assert.NoError(t, err, "the cap is per person")
}

func TestImportService_ReviewImportJob(t *testing.T) {
	ctx := context.Background()
	request := func(t *testing.T, svc *services.ImportService, refs ...string) *domain.ImportJob {
		t.Helper()
		in := domain.CreateImportJobInput{Name: "Request"}
		for _, ref := range refs {
			in.Sources = append(in.Sources, domain.CreateImportSourceInput{SourceType: domain.ImportSourceYouTubeChannel, Ref: ref})
		}
		job, err := svc.CreateImportJob(ctx, importUser, in)
		require.NoError(t, err)
		return job
	}

	t.Run("only an admin reviews, and a decline says why", func(t *testing.T) {
		svc := newImportService(newFakeImportRepo(), &fakeLister{}, nil, &fakeCreator{})
		job := request(t, svc, "@a")
		_, err := svc.ReviewImportJob(ctx, importUser, job.ID, true, "")
		assert.ErrorIs(t, err, domain.ErrForbidden)
		_, err = svc.ReviewImportJob(ctx, importAdmin, job.ID, false, "  ")
		assert.ErrorIs(t, err, domain.ErrInvalidInput)
		_, err = svc.ReviewImportJob(ctx, importAdmin, 999, true, "")
		assert.ErrorIs(t, err, domain.ErrNotFound)
	})

	t.Run("decline records the reason and lists nothing", func(t *testing.T) {
		yt := &fakeLister{}
		svc := newImportService(newFakeImportRepo(), yt, nil, &fakeCreator{})
		job := request(t, svc, "@a")
		got, err := svc.ReviewImportJob(ctx, importAdmin, job.ID, false, " Already in the library ")
		require.NoError(t, err)
		assert.Equal(t, domain.ImportRequestStatusDeclined, got.RequestStatus)
		assert.Equal(t, "Already in the library", *got.ReviewNote)
		require.NotNil(t, got.ReviewedAt)
		assert.Equal(t, 0, yt.lists)
		_, err = svc.ReviewImportJob(ctx, importAdmin, job.ID, true, "")
		assert.ErrorIs(t, err, domain.ErrInvalidInput, "a reviewed request can't be reviewed again")
	})

	t.Run("approve re-resolves and lists every source", func(t *testing.T) {
		repo := newFakeImportRepo()
		yt := &fakeLister{batches: [][]*domain.ImportItemWithDetails{{candidate("a", domain.ContentTypeYouTubeVideo)}}}
		svc := newImportService(repo, yt, nil, &fakeCreator{})
		job := request(t, svc, "@a", "@b")
		resolvedAtRequest := yt.resolves

		got, err := svc.ReviewImportJob(ctx, importAdmin, job.ID, true, "")
		require.NoError(t, err)
		assert.Equal(t, domain.ImportRequestStatusApproved, got.RequestStatus)
		assert.Nil(t, got.ReviewNote)
		assert.Equal(t, resolvedAtRequest+2, yt.resolves, "each source is resolved again when approved")
		assert.Equal(t, 2, yt.lists)
		stored, err := svc.GetImportJob(ctx, importUser, job.ID)
		require.NoError(t, err)
		for _, src := range stored.Sources {
			assert.Equal(t, domain.ImportSourceStatusReady, src.Status)
		}
	})

	t.Run("a source that no longer resolves fails on its own", func(t *testing.T) {
		repo := newFakeImportRepo()
		yt := &fakeLister{}
		svc := newImportService(repo, yt, nil, &fakeCreator{})
		job := request(t, svc, "@gone")
		yt.resolveErr = fmt.Errorf("%w: no channel", domain.ErrNotFound)

		got, err := svc.ReviewImportJob(ctx, importAdmin, job.ID, true, "")
		require.NoError(t, err)
		assert.Equal(t, domain.ImportRequestStatusApproved, got.RequestStatus)
		assert.Equal(t, domain.ImportSourceStatusFailed, got.Sources[0].Status)
		assert.Contains(t, *got.Sources[0].StatusDetail, "could not be found")
		assert.Equal(t, 0, yt.lists)
	})
}

func TestImportService_DontImportAndClose(t *testing.T) {
	ctx := context.Background()
	repo := newFakeImportRepo()
	yt := &fakeLister{batches: [][]*domain.ImportItemWithDetails{{
		candidate("a", domain.ContentTypeYouTubeVideo), candidate("b", domain.ContentTypeYouTubeVideo), candidate("c", domain.ContentTypeYouTubeVideo),
	}}}
	creator := &fakeCreator{}
	svc := newImportService(repo, yt, nil, creator)
	job, err := svc.CreateImportJob(ctx, importAdmin, domain.CreateImportJobInput{
		Name: "x", Sources: []domain.CreateImportSourceInput{{SourceType: domain.ImportSourceYouTubeChannel, Ref: "@x"}},
	})
	require.NoError(t, err)
	items, err := svc.ListImportItems(ctx, job.ID)
	require.NoError(t, err)
	a, b, c := items[0].ID, items[1].ID, items[2].ID

	_, err = svc.SetItemsExcluded(ctx, nil, job.ID, []int{a}, true)
	assert.ErrorIs(t, err, domain.ErrForbidden)

	// Anyone marks a row "don't import", and anyone can clear it.
	n, err := svc.SetItemsExcluded(ctx, importUser, job.ID, []int{a, b}, true)
	require.NoError(t, err)
	assert.Equal(t, 2, n)
	other := &domain.AuthenticatedUser{ID: 3, Role: domain.UserRoleDefault}
	n, err = svc.SetItemsExcluded(ctx, other, job.ID, []int{b}, false)
	require.NoError(t, err)
	assert.Equal(t, 1, n)
	n, err = svc.SetItemsExcluded(ctx, other, job.ID, []int{b}, false)
	require.NoError(t, err)
	assert.Equal(t, 0, n, "already unmarked: nothing changes")

	// An excluded row is counted, not imported.
	res, err := svc.ImportItems(ctx, importUser, job.ID, []int{a, b})
	require.NoError(t, err)
	assert.Equal(t, domain.ImportBatchResult{Queued: 1, Excluded: 1}, *res)
	assert.Len(t, creator.youtube, 1)
	n, err = svc.SetItemsExcluded(ctx, importUser, job.ID, []int{b}, true)
	require.NoError(t, err)
	assert.Equal(t, 0, n, "an imported row can't be marked")

	// Only an admin closes; a closed import is hidden from everyone else and read-only.
	_, err = svc.CloseImportJob(ctx, importUser, job.ID, true)
	assert.ErrorIs(t, err, domain.ErrForbidden)
	closed, err := svc.CloseImportJob(ctx, importAdmin, job.ID, true)
	require.NoError(t, err)
	require.NotNil(t, closed.ClosedAt)

	got, err := svc.GetImportJob(ctx, importUser, job.ID)
	require.NoError(t, err)
	assert.Nil(t, got, "hidden from a non-admin")
	got, err = svc.GetImportJob(ctx, importAdmin, job.ID)
	require.NoError(t, err)
	assert.NotNil(t, got, "an admin still opens it")
	jobs, err := svc.ListImportJobs(ctx, importUser, true)
	require.NoError(t, err)
	assert.Empty(t, jobs, "includeClosed is ignored for a non-admin")
	jobs, err = svc.ListImportJobs(ctx, importAdmin, false)
	require.NoError(t, err)
	assert.Empty(t, jobs)
	jobs, err = svc.ListImportJobs(ctx, importAdmin, true)
	require.NoError(t, err)
	assert.Len(t, jobs, 1)

	_, err = svc.SetItemsExcluded(ctx, importUser, job.ID, []int{c}, true)
	assert.ErrorIs(t, err, domain.ErrInvalidInput)
	_, err = svc.ImportItems(ctx, importAdmin, job.ID, []int{c})
	assert.ErrorIs(t, err, domain.ErrInvalidInput, "a closed import imports nothing, even for an admin")

	reopened, err := svc.CloseImportJob(ctx, importAdmin, job.ID, false)
	require.NoError(t, err)
	assert.Nil(t, reopened.ClosedAt)
	_, err = svc.ImportItems(ctx, importUser, job.ID, []int{c})
	assert.NoError(t, err)
}

func TestImportService_ARequestCannotBeImportedFrom(t *testing.T) {
	svc := newImportService(newFakeImportRepo(), &fakeLister{}, nil, &fakeCreator{})
	job, err := svc.CreateImportJob(context.Background(), importUser, domain.CreateImportJobInput{
		Name: "x", Sources: []domain.CreateImportSourceInput{{SourceType: domain.ImportSourceYouTubeChannel, Ref: "@x"}},
	})
	require.NoError(t, err)
	_, err = svc.ImportItems(context.Background(), importUser, job.ID, []int{1})
	assert.ErrorIs(t, err, domain.ErrInvalidInput)
	_, err = svc.SetItemsExcluded(context.Background(), importUser, job.ID, []int{1}, true)
	assert.ErrorIs(t, err, domain.ErrInvalidInput)
}

// gatedLister emits its first batch, then waits on gate before the rest, so a
// test can watch a source part-way through its listing.
type gatedLister struct {
	fakeLister
	gate chan struct{}
}

func (l *gatedLister) List(_ context.Context, _ portservices.ResolvedImportSource, _ *domain.ImportPersonRole, emit portservices.ImportBatchFunc) error {
	for i, b := range l.batches {
		if i == 1 {
			<-l.gate
		}
		if err := emit(b); err != nil {
			return err
		}
	}
	return l.listErr
}

// listingUntil receives listing snapshots until one satisfies done.
func listingUntil(t *testing.T, ch <-chan domain.ImportListingProgress, done func(domain.ImportListingProgress) bool) domain.ImportListingProgress {
	t.Helper()
	deadline := time.After(2 * time.Second)
	for {
		select {
		case p, ok := <-ch:
			require.True(t, ok, "closed before the wanted snapshot")
			if done(p) {
				return p
			}
		case <-deadline:
			t.Fatal("wanted listing snapshot never published")
			return domain.ImportListingProgress{}
		}
	}
}

func TestSubscribeListingProgress_NonAdminForbidden(t *testing.T) {
	svc := newImportService(newFakeImportRepo(), &fakeLister{}, nil, &fakeCreator{})
	_, err := svc.SubscribeListingProgress(context.Background(), importUser, 1)
	assert.ErrorIs(t, err, domain.ErrForbidden)
	_, err = svc.SubscribeListingProgress(context.Background(), nil, 1)
	assert.ErrorIs(t, err, domain.ErrForbidden)
}

func TestSubscribeListingProgress_UnknownJobNotFound(t *testing.T) {
	svc := newImportService(newFakeImportRepo(), &fakeLister{}, nil, &fakeCreator{})
	_, err := svc.SubscribeListingProgress(context.Background(), importAdmin, 999)
	assert.ErrorIs(t, err, domain.ErrNotFound)
}

func TestListSource_PublishesStagedCountsThenReady(t *testing.T) {
	repo := newFakeImportRepo()
	gate := make(chan struct{})
	yt := &gatedLister{
		fakeLister: fakeLister{batches: [][]*domain.ImportItemWithDetails{
			{candidate("a", domain.ContentTypeYouTubeVideo), candidate("b", domain.ContentTypeYouTubeVideo)},
			{candidate("c", domain.ContentTypeYouTubeVideo)},
		}},
		gate: gate,
	}
	listers := map[domain.ImportSourceType]portservices.ImportSourceLister{domain.ImportSourceYouTubeChannel: yt}
	// Spawned work runs in a goroutine, as in production, so the listing is
	// still in progress when the admin subscribes.
	svc := services.NewImportService(repo, listers, &fakeCreator{},
		services.WithImportSpawn(func(f func()) { go f() }), fixedNow, services.WithImportProgressInterval(5*time.Millisecond))
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()

	job, err := svc.CreateImportJob(ctx, importAdmin, domain.CreateImportJobInput{
		Name: "x", Sources: []domain.CreateImportSourceInput{{SourceType: domain.ImportSourceYouTubeChannel, Ref: "@x"}},
	})
	require.NoError(t, err)
	srcID := job.Sources[0].ID

	ch, err := svc.SubscribeListingProgress(ctx, importAdmin, job.ID)
	require.NoError(t, err)
	// The first batch is staged; the gate holds the second back until we've seen that.
	mid := listingUntil(t, ch, func(p domain.ImportListingProgress) bool {
		return len(p.Sources) == 1 && p.Sources[0].Staged == 2
	})
	assert.True(t, mid.Listing)
	assert.Equal(t, 1, mid.Sources[0].Batches)
	assert.Equal(t, domain.ImportSourceStatusListing, mid.Sources[0].Status)

	close(gate)
	end := listingUntil(t, ch, func(p domain.ImportListingProgress) bool { return !p.Listing })
	assert.Equal(t, []domain.ImportSourceListingProgress{
		{SourceID: srcID, Staged: 3, Batches: 2, Status: domain.ImportSourceStatusReady},
	}, end.Sources)
}

func TestListSource_FailurePublishesFailed(t *testing.T) {
	repo := newFakeImportRepo()
	yt := &fakeLister{
		batches: [][]*domain.ImportItemWithDetails{{candidate("a", domain.ContentTypeYouTubeVideo)}},
		listErr: fmt.Errorf("%w: status 403", domain.ErrYouTubeAPI),
	}
	svc := newImportService(repo, yt, nil, &fakeCreator{}) // listing runs inline, so it has finished by subscribe time
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()

	job, err := svc.CreateImportJob(ctx, importAdmin, domain.CreateImportJobInput{
		Name: "x", Sources: []domain.CreateImportSourceInput{{SourceType: domain.ImportSourceYouTubeChannel, Ref: "@x"}},
	})
	require.NoError(t, err)
	ch, err := svc.SubscribeListingProgress(ctx, importAdmin, job.ID)
	require.NoError(t, err)
	p := listingUntil(t, ch, func(p domain.ImportListingProgress) bool { return !p.Listing && len(p.Sources) == 1 })
	assert.Equal(t, []domain.ImportSourceListingProgress{
		{SourceID: job.Sources[0].ID, Staged: 1, Batches: 1, Status: domain.ImportSourceStatusFailed},
	}, p.Sources)
}

// --- request description ------------------------------------------------

func TestCreateImportJob_DescriptionOnlyIsAccepted(t *testing.T) {
	repo := newFakeImportRepo()
	yt := &fakeLister{}
	svc := newImportService(repo, yt, nil, &fakeCreator{})
	desc := "The Gaither Vocal Band Christmas specials, the ones with the choir."

	job, err := svc.CreateImportJob(context.Background(), importUser, domain.CreateImportJobInput{Name: "Gaither", Description: &desc})
	require.NoError(t, err)
	assert.Empty(t, job.Sources)
	assert.Equal(t, domain.ImportRequestStatusRequested, job.RequestStatus, "a request from someone else waits for an admin")
	require.NotNil(t, job.Description)
	assert.Equal(t, desc, *job.Description)
	assert.Equal(t, 0, yt.resolves, "no source to resolve")
	assert.Equal(t, 0, yt.lists)

	own, err := svc.CreateImportJob(context.Background(), importAdmin, domain.CreateImportJobInput{Name: "Gaither", Description: &desc})
	require.NoError(t, err)
	assert.Equal(t, domain.ImportRequestStatusApproved, own.RequestStatus)
	assert.Empty(t, own.Sources)
	assert.Equal(t, 0, yt.lists, "an admin's import with no sources lists nothing")
}

func TestCreateImportJob_NeitherNameDescriptionNorSourcesRejected(t *testing.T) {
	repo := newFakeImportRepo()
	svc := newImportService(repo, &fakeLister{}, nil, &fakeCreator{})
	blank, markupOnly := "   ", "<script>alert(1)</script>"

	cases := map[string]domain.CreateImportJobInput{
		"name only":                       {Name: "x"},
		"blank description, no sources":   {Name: "x", Description: &blank},
		"description that sanitizes away": {Name: "x", Description: &markupOnly},
		"no name, description only":       {Name: " ", Description: &blank},
	}
	// An empty rich-text editor sends markup with no visible text.
	for _, empty := range emptyEditorOutputs {
		d := empty
		cases["empty editor "+empty] = domain.CreateImportJobInput{Name: "x", Description: &d}
	}
	for name, input := range cases {
		t.Run(name, func(t *testing.T) {
			_, err := svc.CreateImportJob(context.Background(), importUser, input)
			assert.ErrorIs(t, err, domain.ErrInvalidInput)
		})
	}
	assert.Empty(t, repo.jobs, "nothing is saved when the request is rejected")
}

// emptyEditorOutputs are descriptions with no visible text: what an empty
// rich-text editor sends, and an image-only body (an image has no text to read).
var emptyEditorOutputs = []string{
	`<p></p>`,
	`<p><br></p>`,
	`<p> </p>`,
	`<p>&nbsp;</p>`,
	`<p><img src="https://example.com/a.png" alt=""></p>`,
}

func TestCreateImportJob_VisibleTextDescriptionAccepted(t *testing.T) {
	svc := newImportService(newFakeImportRepo(), &fakeLister{}, nil, &fakeCreator{})
	desc := `<p>Hello</p>`
	job, err := svc.CreateImportJob(context.Background(), importUser, domain.CreateImportJobInput{Name: "x", Description: &desc})
	require.NoError(t, err)
	require.NotNil(t, job.Description)
	assert.Equal(t, "<p>Hello</p>", *job.Description, "visible text is stored, sanitized")
}

func TestCreateImportJob_EmptyEditorWithSourceIsAccepted(t *testing.T) {
	yt := &fakeLister{}
	svc := newImportService(newFakeImportRepo(), yt, nil, &fakeCreator{})
	empty := `<p></p>`
	job, err := svc.CreateImportJob(context.Background(), importUser, domain.CreateImportJobInput{
		Name: "x", Description: &empty,
		Sources: []domain.CreateImportSourceInput{{SourceType: domain.ImportSourceYouTubeChannel, Ref: "@x"}},
	})
	require.NoError(t, err, "a source is enough; an empty description is simply not stored")
	assert.Nil(t, job.Description)
}

func TestCreateImportJob_DescriptionOnlyRequestsCountAgainstTheCap(t *testing.T) {
	repo := newFakeImportRepo()
	svc := newImportService(repo, &fakeLister{}, nil, &fakeCreator{})
	ctx := context.Background()
	desc := "Describe what you want."
	input := domain.CreateImportJobInput{Name: "x", Description: &desc}
	for range domain.MaxPendingImportRequests {
		_, err := svc.CreateImportJob(ctx, importUser, input)
		require.NoError(t, err)
	}
	_, err := svc.CreateImportJob(ctx, importUser, input)
	assert.ErrorIs(t, err, domain.ErrInvalidInput, "a description-only request is a pending request too")
	assert.Len(t, repo.jobs, domain.MaxPendingImportRequests)
}

func TestCreateImportJob_DescriptionSanitized(t *testing.T) {
	repo := newFakeImportRepo()
	svc := newImportService(repo, &fakeLister{}, nil, &fakeCreator{})
	raw := `  <p><strong>Trusted</strong></p><script>alert(1)</script>` +
		`<p onclick="steal()">Hi <a href="javascript:steal()">link</a></p>  `

	job, err := svc.CreateImportJob(context.Background(), importAdmin, domain.CreateImportJobInput{Name: "x", Description: &raw})
	require.NoError(t, err)
	require.NotNil(t, job.Description)
	got := *job.Description
	assert.Contains(t, got, "<p><strong>Trusted</strong></p>", "supported tags are kept")
	assert.NotContains(t, got, "<script", "script is stripped")
	assert.NotContains(t, got, "onclick", "event handlers are stripped")
	assert.NotContains(t, got, "javascript:", "unsafe link schemes are stripped")
	assert.Equal(t, got, strings.TrimSpace(got), "stored description is trimmed")
}

func TestCreateImportJob_DescriptionTooLong(t *testing.T) {
	repo := newFakeImportRepo()
	svc := newImportService(repo, &fakeLister{}, nil, &fakeCreator{})
	ctx := context.Background()

	atLimit := strings.Repeat("a", domain.MaxImportJobDescriptionChars)
	job, err := svc.CreateImportJob(ctx, importUser, domain.CreateImportJobInput{Name: "x", Description: &atLimit})
	require.NoError(t, err, "exactly the limit is accepted")
	require.NotNil(t, job.Description)

	over := strings.Repeat("a", domain.MaxImportJobDescriptionChars+1)
	_, err = svc.CreateImportJob(ctx, importUser, domain.CreateImportJobInput{Name: "x", Description: &over})
	assert.ErrorIs(t, err, domain.ErrInvalidInput)
	assert.Len(t, repo.jobs, 1, "the over-long request is not saved")
}

func TestUpdateImportJobDescription_OwnerOnly(t *testing.T) {
	repo := newFakeImportRepo()
	svc := newImportService(repo, &fakeLister{}, nil, &fakeCreator{})
	ctx := context.Background()
	first := "first"
	job, err := svc.CreateImportJob(ctx, importUser, domain.CreateImportJobInput{Name: "Request", Description: &first})
	require.NoError(t, err)
	other := &domain.AuthenticatedUser{ID: 3, Role: domain.UserRoleDefault}

	_, err = svc.UpdateImportJobDescription(ctx, importAdmin, job.ID, "admin edit")
	assert.ErrorIs(t, err, domain.ErrForbidden, "an admin who did not request the import may not edit its description")
	_, err = svc.UpdateImportJobDescription(ctx, other, job.ID, "other edit")
	assert.ErrorIs(t, err, domain.ErrForbidden)
	_, err = svc.UpdateImportJobDescription(ctx, nil, job.ID, "anonymous edit")
	assert.ErrorIs(t, err, domain.ErrForbidden)
	require.NotNil(t, repo.jobs[job.ID].Description)
	assert.Equal(t, "first", *repo.jobs[job.ID].Description, "a refused edit changes nothing")

	got, err := svc.UpdateImportJobDescription(ctx, importUser, job.ID, "  <p>second</p>  ")
	require.NoError(t, err)
	require.NotNil(t, got.Description)
	assert.Equal(t, "<p>second</p>", *got.Description)
}

func TestUpdateImportJobDescription_BlankRejected(t *testing.T) {
	repo := newFakeImportRepo()
	svc := newImportService(repo, &fakeLister{}, nil, &fakeCreator{})
	ctx := context.Background()
	first := "first"
	job, err := svc.CreateImportJob(ctx, importUser, domain.CreateImportJobInput{Name: "Request", Description: &first})
	require.NoError(t, err)

	_, err = svc.UpdateImportJobDescription(ctx, importUser, job.ID, "   ")
	assert.ErrorIs(t, err, domain.ErrInvalidInput, "clearing the description would leave a request with nothing to read")
	assert.Equal(t, "first", *repo.jobs[job.ID].Description)

	for _, empty := range emptyEditorOutputs {
		_, err = svc.UpdateImportJobDescription(ctx, importUser, job.ID, empty)
		assert.ErrorIs(t, err, domain.ErrInvalidInput, "an empty editor is not a description: %s", empty)
	}
	assert.Equal(t, "first", *repo.jobs[job.ID].Description, "refused edits change nothing")
}

func TestUpdateImportJobDescription_ClosedImportRejected(t *testing.T) {
	repo := newFakeImportRepo()
	svc := newImportService(repo, &fakeLister{}, nil, &fakeCreator{})
	ctx := context.Background()
	first := "first"
	job, err := svc.CreateImportJob(ctx, importUser, domain.CreateImportJobInput{Name: "Request", Description: &first})
	require.NoError(t, err)
	_, err = svc.CloseImportJob(ctx, importAdmin, job.ID, true)
	require.NoError(t, err)

	_, err = svc.UpdateImportJobDescription(ctx, importUser, job.ID, "second")
	assert.ErrorIs(t, err, domain.ErrInvalidInput)
	assert.Equal(t, "first", *repo.jobs[job.ID].Description, "a closed import is read-only")
}

func TestUpdateImportJobDescription_UnknownJobNotFound(t *testing.T) {
	svc := newImportService(newFakeImportRepo(), &fakeLister{}, nil, &fakeCreator{})
	_, err := svc.UpdateImportJobDescription(context.Background(), importUser, 999, "x")
	assert.ErrorIs(t, err, domain.ErrNotFound)
}

func TestReviewImportJob_ApproveWithNoSourcesStartsNothing(t *testing.T) {
	ctx := context.Background()
	repo := newFakeImportRepo()
	yt := &fakeLister{}
	svc := newImportService(repo, yt, nil, &fakeCreator{})
	desc := "Describe what you want; an admin picks the sources later."
	job, err := svc.CreateImportJob(ctx, importUser, domain.CreateImportJobInput{Name: "Describe", Description: &desc})
	require.NoError(t, err)

	got, err := svc.ReviewImportJob(ctx, importAdmin, job.ID, true, "")
	require.NoError(t, err)
	assert.Equal(t, domain.ImportRequestStatusApproved, got.RequestStatus)
	assert.Empty(t, got.Sources)
	require.NotNil(t, got.Description)
	assert.Equal(t, desc, *got.Description)
	assert.Equal(t, 0, yt.resolves, "nothing to resolve")
	assert.Equal(t, 0, yt.lists, "nothing to list")
}

// --- AddImportJobSources --------------------------------------------------------

func ytSources(refs ...string) []domain.CreateImportSourceInput {
	out := make([]domain.CreateImportSourceInput, len(refs))
	for i, ref := range refs {
		out[i] = domain.CreateImportSourceInput{SourceType: domain.ImportSourceYouTubeChannel, Ref: ref}
	}
	return out
}

func describedRequest(t *testing.T, svc *services.ImportService, actor *domain.AuthenticatedUser) *domain.ImportJob {
	t.Helper()
	desc := "Find me good sermons."
	job, err := svc.CreateImportJob(context.Background(), actor, domain.CreateImportJobInput{Name: "Sermons", Description: &desc})
	require.NoError(t, err)
	return job
}

func TestAddImportJobSources_RequesterWhileWaitingSavesWaiting(t *testing.T) {
	repo := newFakeImportRepo()
	yt := &fakeLister{}
	svc := newImportService(repo, yt, nil, &fakeCreator{})
	job := describedRequest(t, svc, importUser)

	got, err := svc.AddImportJobSources(context.Background(), importUser, job.ID, ytSources("a", "b"))
	require.NoError(t, err)
	require.Len(t, got.Sources, 2)
	for _, s := range got.Sources {
		assert.Equal(t, domain.ImportSourceStatusWaiting, s.Status, "unreviewed sources wait")
	}
	assert.Equal(t, 0, yt.lists, "nothing lists before an admin approves")

	_, err = svc.ReviewImportJob(context.Background(), importAdmin, job.ID, true, "")
	require.NoError(t, err)
	assert.Equal(t, 2, yt.lists, "approval lists the sources the requester added")
}

func TestAddImportJobSources_AdminOnApprovedStartsListing(t *testing.T) {
	repo := newFakeImportRepo()
	yt := &fakeLister{}
	svc := newImportService(repo, yt, nil, &fakeCreator{})
	job := describedRequest(t, svc, importUser)
	_, err := svc.ReviewImportJob(context.Background(), importAdmin, job.ID, true, "")
	require.NoError(t, err)

	got, err := svc.AddImportJobSources(context.Background(), importAdmin, job.ID, ytSources("a"))
	require.NoError(t, err, "this is the description-only dead end")
	require.Len(t, got.Sources, 1)
	assert.NotEqual(t, domain.ImportSourceStatusWaiting, got.Sources[0].Status, "listing began (the inline spawner may already have finished it)")
	assert.Equal(t, 1, yt.lists, "an admin's added source starts listing at once")
}

func TestAddImportJobSources_Forbidden(t *testing.T) {
	ctx := context.Background()
	repo := newFakeImportRepo()
	svc := newImportService(repo, &fakeLister{}, nil, &fakeCreator{})
	job := describedRequest(t, svc, importUser)
	other := &domain.AuthenticatedUser{ID: 3, Role: domain.UserRoleDefault}

	_, err := svc.AddImportJobSources(ctx, nil, job.ID, ytSources("a"))
	assert.ErrorIs(t, err, domain.ErrForbidden)
	_, err = svc.AddImportJobSources(ctx, other, job.ID, ytSources("a"))
	assert.ErrorIs(t, err, domain.ErrForbidden, "someone else's request")

	_, err = svc.ReviewImportJob(ctx, importAdmin, job.ID, true, "")
	require.NoError(t, err)
	_, err = svc.AddImportJobSources(ctx, importUser, job.ID, ytSources("a"))
	assert.ErrorIs(t, err, domain.ErrForbidden, "after approval adding sources spends quota: admin only")
	assert.Empty(t, repo.jobs[job.ID].Sources, "refused calls save nothing")
}

func TestAddImportJobSources_ClosedOrDeclinedRejected(t *testing.T) {
	ctx := context.Background()
	repo := newFakeImportRepo()
	svc := newImportService(repo, &fakeLister{}, nil, &fakeCreator{})

	closed := describedRequest(t, svc, importUser)
	_, err := svc.CloseImportJob(ctx, importAdmin, closed.ID, true)
	require.NoError(t, err)
	_, err = svc.AddImportJobSources(ctx, importAdmin, closed.ID, ytSources("a"))
	assert.ErrorIs(t, err, domain.ErrInvalidInput)

	declined := describedRequest(t, svc, importUser)
	_, err = svc.ReviewImportJob(ctx, importAdmin, declined.ID, false, "no")
	require.NoError(t, err)
	_, err = svc.AddImportJobSources(ctx, importAdmin, declined.ID, ytSources("a"))
	assert.ErrorIs(t, err, domain.ErrInvalidInput, "a declined request takes no sources")
	_, err = svc.AddImportJobSources(ctx, importUser, declined.ID, ytSources("a"))
	assert.ErrorIs(t, err, domain.ErrForbidden, "the requester is past the review window")
}

func TestAddImportJobSources_CapCountsExistingSources(t *testing.T) {
	ctx := context.Background()
	repo := newFakeImportRepo()
	svc := newImportService(repo, &fakeLister{}, nil, &fakeCreator{})
	job := describedRequest(t, svc, importUser)

	refs := make([]string, domain.MaxImportSourcesPerJob)
	for i := range refs {
		refs[i] = fmt.Sprintf("r%d", i)
	}
	_, err := svc.AddImportJobSources(ctx, importUser, job.ID, ytSources(refs[:domain.MaxImportSourcesPerJob-1]...))
	require.NoError(t, err, "up to the cap is fine")

	_, err = svc.AddImportJobSources(ctx, importUser, job.ID, ytSources("x", "y"))
	assert.ErrorIs(t, err, domain.ErrInvalidInput, "existing sources count toward the cap")
	assert.Len(t, repo.jobs[job.ID].Sources, domain.MaxImportSourcesPerJob-1)
}

func TestAddImportJobSources_BadInputSavesNothing(t *testing.T) {
	ctx := context.Background()
	repo := newFakeImportRepo()
	yt := &fakeLister{}
	svc := newImportService(repo, yt, nil, &fakeCreator{})
	job := describedRequest(t, svc, importUser)

	_, err := svc.AddImportJobSources(ctx, importUser, job.ID, nil)
	assert.ErrorIs(t, err, domain.ErrInvalidInput, "at least one source")

	yt.resolveErr = domain.ErrNotFound
	_, err = svc.AddImportJobSources(ctx, importUser, job.ID, ytSources("a", "b"))
	assert.ErrorIs(t, err, domain.ErrNotFound)
	assert.Empty(t, repo.jobs[job.ID].Sources, "a source that does not resolve saves none of the batch")

	_, err = svc.AddImportJobSources(ctx, importUser, 999, ytSources("a"))
	assert.ErrorIs(t, err, domain.ErrNotFound, "unknown import")
}
