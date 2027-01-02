package services_test

import (
	"context"
	"encoding/json"
	"testing"
	"time"

	"github.com/CodeWarrior-debug/perspectize/backend/internal/core/domain"
	portservices "github.com/CodeWarrior-debug/perspectize/backend/internal/core/ports/services"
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

// A claim with no effective date takes the injected clock's UTC day, not the wall clock's.
func TestCreateClaim_EffectiveDateDefaultsToInjectedClockDay(t *testing.T) {
	at := time.Date(2020, 1, 2, 23, 30, 0, 0, time.UTC)
	var saved *domain.Content
	repo := &mockContentRepository{
		createFn: func(ctx context.Context, c *domain.Content) (*domain.Content, error) {
			saved = c
			return c, nil
		},
	}
	svc := services.NewContentService(repo, &mockYouTubeClient{}, nil,
		services.WithClock(func() time.Time { return at }))

	_, err := svc.CreateClaim(context.Background(), 7, portservices.CreateClaimInput{Text: "Rates rose today"})

	require.NoError(t, err)
	require.NotNil(t, saved)
	var fields map[string]string
	require.NoError(t, json.Unmarshal(saved.CustomFields, &fields))
	assert.Equal(t, "2020-01-02", fields["effectiveDate"])
}

// An edit that leaves the effective date empty, on a claim with none stored, takes the injected clock's UTC day.
func TestUpdateClaim_EmptyEffectiveDateUsesInjectedClockDay(t *testing.T) {
	at := time.Date(2020, 1, 2, 23, 30, 0, 0, time.UTC)
	var gotFields json.RawMessage
	repo := &mockContentRepository{
		getByIDFn: func(ctx context.Context, id int) (*domain.Content, error) {
			return &domain.Content{ID: id, AddedByUserID: 7}, nil
		},
		updateClaimFn: func(ctx context.Context, id, ownerID int, text, html string, customFields json.RawMessage) (*domain.Content, error) {
			gotFields = customFields
			return &domain.Content{ID: id}, nil
		},
	}
	svc := services.NewContentService(repo, &mockYouTubeClient{}, nil,
		services.WithClock(func() time.Time { return at }))

	_, err := svc.UpdateClaim(context.Background(), 7, portservices.UpdateClaimInput{ContentID: 5, Text: "Rates rose"})

	require.NoError(t, err)
	var fields map[string]string
	require.NoError(t, json.Unmarshal(gotFields, &fields))
	assert.Equal(t, "2020-01-02", fields["effectiveDate"])
}
