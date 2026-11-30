package repositories

import (
	"context"
	"errors"
	"testing"

	"github.com/CodeWarrior-debug/perspectize/backend/internal/adapters/repositories/postgres"
	"github.com/CodeWarrior-debug/perspectize/backend/internal/perf/querycount"
	"github.com/DATA-DOG/go-sqlmock"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	gormpg "gorm.io/driver/postgres"
	"gorm.io/gorm"
	"gorm.io/gorm/logger"
)

// Query budget for the message retention sweep's prune: one DELETE per sweep,
// whatever the number of threads or deleted rows.
func TestRetentionBudget_PruneIsOneStatement(t *testing.T) {
	sqlDB, mock, err := sqlmock.New()
	require.NoError(t, err)
	t.Cleanup(func() { _ = sqlDB.Close() })
	db, err := gorm.Open(gormpg.New(gormpg.Config{Conn: sqlDB}), &gorm.Config{
		DisableAutomaticPing:   true,
		SkipDefaultTransaction: true,
		Logger:                 logger.Default.LogMode(logger.Silent),
	})
	require.NoError(t, err)
	repo := postgres.NewGormMessageRetentionRepository(db)
	counter := querycount.Attach(t, db)

	mock.ExpectExec(`DELETE FROM messages`).WillReturnResult(sqlmock.NewResult(0, 4))
	deleted, err := repo.PruneToNewest(context.Background(), 10)
	require.NoError(t, err)
	assert.Equal(t, int64(4), deleted)
	counter.AssertExactly(t, 1)
	require.NoError(t, mock.ExpectationsWereMet())
}

func TestRetentionBudget_PruneErrorKeepsSweepPrefix(t *testing.T) {
	sqlDB, mock, err := sqlmock.New()
	require.NoError(t, err)
	t.Cleanup(func() { _ = sqlDB.Close() })
	db, err := gorm.Open(gormpg.New(gormpg.Config{Conn: sqlDB}), &gorm.Config{
		DisableAutomaticPing:   true,
		SkipDefaultTransaction: true,
		Logger:                 logger.Default.LogMode(logger.Silent),
	})
	require.NoError(t, err)
	boom := errors.New("connection reset")
	mock.ExpectExec(`DELETE FROM messages`).WillReturnError(boom)

	_, err = postgres.NewGormMessageRetentionRepository(db).PruneToNewest(context.Background(), 10)
	require.ErrorIs(t, err, boom)
	assert.Contains(t, err.Error(), "retention sweep: ")
}
