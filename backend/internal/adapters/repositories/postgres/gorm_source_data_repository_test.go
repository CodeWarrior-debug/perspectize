package postgres

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/CodeWarrior-debug/perspectize/backend/internal/core/domain"
	"github.com/CodeWarrior-debug/perspectize/backend/internal/perf/querycount"
	"github.com/DATA-DOG/go-sqlmock"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestGormSourceDataRepository_ClearOlderThan_IsOneStatement(t *testing.T) {
	db, mock := newMockDB(t)
	repo := NewGormSourceDataRepository(db)
	cutoff := time.Date(2026, 11, 7, 8, 0, 0, 0, time.UTC)
	mock.ExpectExec(`UPDATE content`).WithArgs(cutoff).WillReturnResult(sqlmock.NewResult(0, 7))
	counter := querycount.Attach(t, db)

	n, err := repo.ClearOlderThan(context.Background(), domain.SourceDataTargetYouTubeStatistics, cutoff)

	require.NoError(t, err)
	assert.EqualValues(t, 7, n)
	counter.AssertExactly(t, 1) // one UPDATE however many rows qualify
	assertAllExpectationsMet(t, mock)
}

func TestGormSourceDataRepository_ClearOlderThan_UnknownTargetRunsNoSQL(t *testing.T) {
	db, mock := newMockDB(t)
	repo := NewGormSourceDataRepository(db)
	counter := querycount.Attach(t, db)

	_, err := repo.ClearOlderThan(context.Background(), domain.SourceDataTarget("NOPE"), time.Now())

	assert.ErrorIs(t, err, domain.ErrInvalidInput)
	counter.AssertExactly(t, 0)
	assertAllExpectationsMet(t, mock)
}

func TestGormSourceDataRepository_ClearOlderThan_WrapsDatabaseErrors(t *testing.T) {
	db, mock := newMockDB(t)
	repo := NewGormSourceDataRepository(db)
	boom := errors.New("connection reset")
	mock.ExpectExec(`UPDATE content`).WillReturnError(boom)

	n, err := repo.ClearOlderThan(context.Background(), domain.SourceDataTargetYouTubeStatistics, time.Now())

	assert.ErrorIs(t, err, boom)
	assert.Zero(t, n)
}
