package services_test

import (
	"context"
	"errors"
	"sync"
	"testing"
	"time"

	"github.com/CodeWarrior-debug/perspectize/backend/internal/core/domain"
	"github.com/CodeWarrior-debug/perspectize/backend/internal/core/services"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

type recordedSweep struct {
	trigger string
	ok      bool
	rows    int64
}

// fakeRecorder collects what the service reports to metrics.
type fakeRecorder struct {
	mu    sync.Mutex
	calls []recordedSweep
}

func (f *fakeRecorder) RecordSweep(trigger string, ok bool, rows int64, _ time.Time) {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.calls = append(f.calls, recordedSweep{trigger, ok, rows})
}

func (f *fakeRecorder) got() []recordedSweep {
	f.mu.Lock()
	defer f.mu.Unlock()
	return append([]recordedSweep(nil), f.calls...)
}

type clearResult struct {
	rows int64
	err  error
}

// scriptedRepo answers ClearOlderThan from a queue (zero rows and no error once
// the queue is empty), records every call, and fails a call made with a
// cancelled context the way a database driver does.
type scriptedRepo struct {
	mu      sync.Mutex
	results []clearResult
	calls   []fakeClearCall
}

func (r *scriptedRepo) ClearOlderThan(ctx context.Context, target domain.SourceDataTarget, cutoff time.Time) (int64, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	r.calls = append(r.calls, fakeClearCall{target, cutoff})
	if err := ctx.Err(); err != nil {
		return 0, err
	}
	if len(r.results) == 0 {
		return 0, nil
	}
	next := r.results[0]
	r.results = r.results[1:]
	return next.rows, next.err
}

func (r *scriptedRepo) got() []fakeClearCall {
	r.mu.Lock()
	defer r.mu.Unlock()
	return append([]fakeClearCall(nil), r.calls...)
}

// assertCutoff checks a call cleared data older than days days, give or take a
// minute for test run time.
func assertCutoff(t *testing.T, call fakeClearCall, days int) {
	t.Helper()
	assert.Equal(t, domain.SourceDataTargetYouTubeStatistics, call.target)
	assert.WithinDuration(t, time.Now().Add(-time.Duration(days)*24*time.Hour), call.cutoff, time.Minute)
}

// withMaxAgeDays sets the process-wide retention window for one test.
func withMaxAgeDays(t *testing.T, days int) {
	t.Helper()
	orig := domain.SourceDataMaxAgeDays()
	t.Cleanup(func() { domain.SetSourceDataMaxAgeDays(orig) })
	domain.SetSourceDataMaxAgeDays(days)
}

func TestDefaultRetentionWindowIs28FullDays(t *testing.T) {
	assert.Equal(t, 28, domain.DefaultSourceDataMaxAgeDays)
	assert.Equal(t, 28*24*time.Hour, domain.SourceDataMaxAge())
	assert.Equal(t, 28, domain.SourceDataMaxAgeDays())
}

func TestSweep_UsesTheConfiguredWindowAndRecordsSuccess(t *testing.T) {
	for _, days := range []int{28, 14} { // 28 is the default; 14 proves it follows the variable
		withMaxAgeDays(t, days)
		repo := &scriptedRepo{results: []clearResult{{rows: 3}}}
		rec := &fakeRecorder{}
		svc := services.NewSourceDataRetention(repo, rec)

		res, err := svc.Sweep(context.Background(), services.SweepTriggerSchedule)
		require.NoError(t, err)
		assert.EqualValues(t, 3, res.RowsCleared)
		assert.Equal(t, days, res.MaxAgeDays)
		assert.Equal(t, []recordedSweep{{"schedule", true, 3}}, rec.got())
		calls := repo.got()
		require.Len(t, calls, 1, "one statement however many rows qualify")
		assertCutoff(t, calls[0], days)
	}
}

func TestSweep_RecordsAFailureAndReturnsTheError(t *testing.T) {
	withMaxAgeDays(t, 28)
	boom := errors.New("connection reset")
	repo := &scriptedRepo{results: []clearResult{{err: boom}}}
	rec := &fakeRecorder{}
	svc := services.NewSourceDataRetention(repo, rec)

	res, err := svc.Sweep(context.Background(), services.SweepTriggerManual)
	require.ErrorIs(t, err, boom)
	assert.EqualValues(t, 0, res.RowsCleared)
	assert.Equal(t, []recordedSweep{{"manual", false, 0}}, rec.got())
}

func TestSweep_AnInterruptedRunIsNotRecordedAsAFailure(t *testing.T) {
	// A deploy (SIGTERM) or a dropped admin request cancels the context. That
	// must not count as a failed sweep, or every deploy mid-sweep would page.
	withMaxAgeDays(t, 28)
	rec := &fakeRecorder{}
	svc := services.NewSourceDataRetention(&scriptedRepo{}, rec)

	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	_, err := svc.Sweep(ctx, services.SweepTriggerSchedule)
	require.ErrorIs(t, err, context.Canceled)
	assert.Empty(t, rec.got(), "an interrupted sweep records neither success nor failure")
}

func TestSweep_WorksWithoutARecorder(t *testing.T) {
	withMaxAgeDays(t, 28)
	svc := services.NewSourceDataRetention(&scriptedRepo{}, nil)

	res, err := svc.Sweep(context.Background(), services.SweepTriggerSchedule)
	require.NoError(t, err)
	assert.EqualValues(t, 0, res.RowsCleared)
}

func TestRunSweep_RefusesNonAdminsWithoutTouchingTheRepository(t *testing.T) {
	repo := &scriptedRepo{}
	rec := &fakeRecorder{}
	svc := services.NewSourceDataRetention(repo, rec)

	for _, actor := range []*domain.AuthenticatedUser{nil, {ID: 1, Role: domain.UserRoleDefault}} {
		_, err := svc.RunSweep(context.Background(), actor)
		assert.ErrorIs(t, err, domain.ErrForbidden)
	}
	assert.Empty(t, rec.got())
	assert.Empty(t, repo.got())
}

func TestRunSweep_RunsTheSameSweepAsTheScheduleWithAManualTrigger(t *testing.T) {
	withMaxAgeDays(t, 28)
	repo := &scriptedRepo{results: []clearResult{{rows: 5}}}
	rec := &fakeRecorder{}
	svc := services.NewSourceDataRetention(repo, rec)

	admin := &domain.AuthenticatedUser{ID: 1, Role: domain.UserRoleAdmin}
	res, err := svc.RunSweep(context.Background(), admin)
	require.NoError(t, err)
	assert.EqualValues(t, 5, res.RowsCleared)
	assert.Equal(t, 28, res.MaxAgeDays)
	assert.Equal(t, []recordedSweep{{"manual", true, 5}}, rec.got())
	calls := repo.got()
	require.Len(t, calls, 1)
	assertCutoff(t, calls[0], 28)
}

func TestRunSchedule_SweepsOnTheScheduleWithAScheduleTrigger(t *testing.T) {
	withMaxAgeDays(t, 28)
	repo := &scriptedRepo{results: []clearResult{{rows: 2}, {rows: 0}}}
	rec := &fakeRecorder{}
	svc := services.NewSourceDataRetention(repo, rec)

	clock := newFakeClock(utc(2026, 12, 5, 14, 0))
	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan struct{})
	go func() {
		defer close(done)
		svc.RunSchedule(ctx, clock, 8)
	}()

	assert.Equal(t, 18*time.Hour, recv(t, clock.asked, "first wait"))
	assert.Empty(t, rec.got(), "nothing runs before the scheduled hour")

	clock.advance(18 * time.Hour)
	assert.Equal(t, 24*time.Hour, recv(t, clock.asked, "second wait"))
	assert.Equal(t, []recordedSweep{{"schedule", true, 2}}, rec.got())

	clock.advance(24 * time.Hour)
	assert.Equal(t, 24*time.Hour, recv(t, clock.asked, "third wait"))
	assert.Equal(t, []recordedSweep{{"schedule", true, 2}, {"schedule", true, 0}}, rec.got())

	cancel()
	recv(t, done, "RunSchedule to stop after cancel")
	assert.Len(t, repo.got(), 2)
}

func TestRunSchedule_AFailedSweepDoesNotStopTomorrowsRun(t *testing.T) {
	withMaxAgeDays(t, 28)
	repo := &scriptedRepo{results: []clearResult{{err: errors.New("db down")}, {rows: 4}}}
	rec := &fakeRecorder{}
	svc := services.NewSourceDataRetention(repo, rec)

	clock := newFakeClock(utc(2026, 12, 5, 7, 0))
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	go svc.RunSchedule(ctx, clock, 8)

	recv(t, clock.asked, "first wait")
	clock.advance(time.Hour)
	recv(t, clock.asked, "second wait")
	clock.advance(24 * time.Hour)
	recv(t, clock.asked, "third wait")

	assert.Equal(t, []recordedSweep{{"schedule", false, 0}, {"schedule", true, 4}}, rec.got())
}
