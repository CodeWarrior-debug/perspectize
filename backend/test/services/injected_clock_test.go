package services_test

import (
	"context"
	"testing"
	"time"

	"github.com/CodeWarrior-debug/perspectize/backend/internal/core/domain"
	"github.com/CodeWarrior-debug/perspectize/backend/internal/core/services"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// Each injected clock must reach the write it stamps, not the wall clock.

func TestLeaveThread_StampsLeftAtWithInjectedClock(t *testing.T) {
	at := time.Date(2026, 3, 4, 5, 6, 7, 0, time.UTC)
	var stamped time.Time
	threadRepo := &mockThreadRepo{
		getThreadFn: func(ctx context.Context, threadID int) (*domain.MessageThread, error) {
			return threadWithParticipants(7, 1, 2), nil
		},
		setLeftFn: func(ctx context.Context, threadID, userID int, when time.Time) error {
			stamped = when
			return nil
		},
	}
	svc := services.NewMessagingService(threadRepo, &mockMessageRepo{}, &mockPublisher{}, newLimiter(100),
		services.WithMessagingClock(func() time.Time { return at }))

	require.NoError(t, svc.LeaveThread(context.Background(), 1, 7))
	assert.True(t, at.Equal(stamped), "left-at = %v, want %v", stamped, at)
}

func TestCreateUserTodo_StartDateUsesInjectedClock(t *testing.T) {
	at := time.Date(2026, 3, 4, 23, 30, 0, 0, time.UTC)
	var got *domain.UserTodo
	todos := &mockUserTodoRepo{createFn: func(ctx context.Context, todo *domain.UserTodo) (*domain.UserTodo, error) {
		got = todo
		return todo, nil
	}}
	svc := services.NewUserTodoService(todos, &mockUserTodoListRepo{}, &mockTodoActionRepo{},
		services.WithUserTodoClock(func() time.Time { return at }))

	status := domain.UserTodoStatusInProgress
	_, err := svc.CreateUserTodo(context.Background(), todoActor, domain.CreateUserTodoInput{
		Name: strPtr("Read the paper"), ActionID: 2, Status: &status,
	})

	require.NoError(t, err)
	require.NotNil(t, got)
	require.NotNil(t, got.StartDate)
	want := time.Date(2026, 3, 4, 0, 0, 0, 0, time.UTC)
	assert.True(t, want.Equal(*got.StartDate), "start date = %v, want %v", *got.StartDate, want)
}

func TestMarkOnboardingSeen_StampsWithInjectedClock(t *testing.T) {
	at := time.Date(2026, 3, 4, 5, 6, 7, 0, time.UTC)
	repo := &mockUserRepository{
		getByIDFn: func(ctx context.Context, id int) (*domain.User, error) {
			return &domain.User{ID: id, Username: "u", Role: domain.UserRoleDefault}, nil
		},
	}
	svc := services.NewUserService(repo, &mockContentRepoForUser{}, &mockPerspectiveRepoForUser{},
		&mockUserTodoRepo{}, &mockUserTodoListRepo{}, &mockTodoActionRepo{},
		services.WithUserClock(func() time.Time { return at }))

	o, err := svc.MarkOnboardingSeen(context.Background(), 1, 0)

	require.NoError(t, err)
	require.NotNil(t, o.CompletedAt)
	assert.Equal(t, "2026-03-04T05:06:07Z", *o.CompletedAt)
}
