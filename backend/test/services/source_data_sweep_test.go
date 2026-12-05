package services_test

import (
	"context"
	"database/sql/driver"
	"errors"
	"sync"
	"testing"
	"time"

	"github.com/CodeWarrior-debug/perspectize/backend/internal/core/domain"
	"github.com/CodeWarrior-debug/perspectize/backend/internal/core/services"
	"github.com/CodeWarrior-debug/perspectize/backend/internal/perf/querycount"
	"github.com/DATA-DOG/go-sqlmock"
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

// cutoffAround matches the UPDATE's time argument: "now minus days", give or
// take a minute for test run time.
type cutoffAround struct{ days int }

func (c cutoffAround) Match(v driver.Value) bool {
	got, ok := v.(time.Time)
	if !ok {
		return false
	}
	want := time.Now().Add(-time.Duration(c.days) * 24 * time.Hour)
	d := got.Sub(want)
	return d > -time.Minute && d < time.Minute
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
		db, mock := newSweeperMockDB(t)
		rec := &fakeRecorder{}
		svc := services.NewSourceDataRetention(db, rec)

		mock.ExpectExec(`UPDATE content`).WithArgs(cutoffAround{days}).WillReturnResult(sqlmock.NewResult(0, 3))
		counter := querycount.Attach(t, db)

		res, err := svc.Sweep(context.Background(), services.SweepTriggerSchedule)
		require.NoError(t, err)
		assert.EqualValues(t, 3, res.RowsCleared)
		assert.Equal(t, days, res.MaxAgeDays)
		assert.Equal(t, []recordedSweep{{"schedule", true, 3}}, rec.got())
		counter.AssertExactly(t, 1) // one UPDATE however many rows qualify
		require.NoError(t, mock.ExpectationsWereMet())
	}
}

func TestSweep_RecordsAFailureAndReturnsTheError(t *testing.T) {
	withMaxAgeDays(t, 28)
	db, mock := newSweeperMockDB(t)
	rec := &fakeRecorder{}
	svc := services.NewSourceDataRetention(db, rec)

	boom := errors.New("connection reset")
	mock.ExpectExec(`UPDATE content`).WillReturnError(boom)

	res, err := svc.Sweep(context.Background(), services.SweepTriggerManual)
	require.ErrorIs(t, err, boom)
	assert.EqualValues(t, 0, res.RowsCleared)
	assert.Equal(t, []recordedSweep{{"manual", false, 0}}, rec.got())
}

func TestSweep_AnInterruptedRunIsNotRecordedAsAFailure(t *testing.T) {
	// A deploy (SIGTERM) or a dropped admin request cancels the context. That
	// must not count as a failed sweep, or every deploy mid-sweep would page.
	withMaxAgeDays(t, 28)
	db, _ := newSweeperMockDB(t)
	rec := &fakeRecorder{}
	svc := services.NewSourceDataRetention(db, rec)

	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	_, err := svc.Sweep(ctx, services.SweepTriggerSchedule)
	require.ErrorIs(t, err, context.Canceled)
	assert.Empty(t, rec.got(), "an interrupted sweep records neither success nor failure")
}

func TestSweep_WorksWithoutARecorder(t *testing.T) {
	withMaxAgeDays(t, 28)
	db, mock := newSweeperMockDB(t)
	svc := services.NewSourceDataRetention(db, nil)
	mock.ExpectExec(`UPDATE content`).WillReturnResult(sqlmock.NewResult(0, 0))

	res, err := svc.Sweep(context.Background(), services.SweepTriggerSchedule)
	require.NoError(t, err)
	assert.EqualValues(t, 0, res.RowsCleared)
}

func TestRunSweep_RefusesNonAdminsWithoutTouchingTheDatabase(t *testing.T) {
	db, mock := newSweeperMockDB(t) // no expectations: any SQL fails the test
	rec := &fakeRecorder{}
	svc := services.NewSourceDataRetention(db, rec)

	for _, actor := range []*domain.AuthenticatedUser{nil, {ID: 1, Role: domain.UserRoleDefault}} {
		_, err := svc.RunSweep(context.Background(), actor)
		assert.ErrorIs(t, err, domain.ErrForbidden)
	}
	assert.Empty(t, rec.got())
	require.NoError(t, mock.ExpectationsWereMet())
}

func TestRunSweep_RunsTheSameSweepAsTheScheduleWithAManualTrigger(t *testing.T) {
	withMaxAgeDays(t, 28)
	db, mock := newSweeperMockDB(t)
	rec := &fakeRecorder{}
	svc := services.NewSourceDataRetention(db, rec)
	mock.ExpectExec(`UPDATE content`).WithArgs(cutoffAround{28}).WillReturnResult(sqlmock.NewResult(0, 5))

	admin := &domain.AuthenticatedUser{ID: 1, Role: domain.UserRoleAdmin}
	res, err := svc.RunSweep(context.Background(), admin)
	require.NoError(t, err)
	assert.EqualValues(t, 5, res.RowsCleared)
	assert.Equal(t, 28, res.MaxAgeDays)
	assert.Equal(t, []recordedSweep{{"manual", true, 5}}, rec.got())
}

func TestRunSchedule_SweepsOnTheScheduleWithAScheduleTrigger(t *testing.T) {
	withMaxAgeDays(t, 28)
	db, mock := newSweeperMockDB(t)
	rec := &fakeRecorder{}
	svc := services.NewSourceDataRetention(db, rec)
	mock.ExpectExec(`UPDATE content`).WithArgs(cutoffAround{28}).WillReturnResult(sqlmock.NewResult(0, 2))
	mock.ExpectExec(`UPDATE content`).WithArgs(cutoffAround{28}).WillReturnResult(sqlmock.NewResult(0, 0))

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
	require.NoError(t, mock.ExpectationsWereMet())
}

func TestRunSchedule_AFailedSweepDoesNotStopTomorrowsRun(t *testing.T) {
	withMaxAgeDays(t, 28)
	db, mock := newSweeperMockDB(t)
	rec := &fakeRecorder{}
	svc := services.NewSourceDataRetention(db, rec)
	mock.ExpectExec(`UPDATE content`).WillReturnError(errors.New("db down"))
	mock.ExpectExec(`UPDATE content`).WillReturnResult(sqlmock.NewResult(0, 4))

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
