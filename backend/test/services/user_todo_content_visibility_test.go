package services_test

import (
	"context"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/CodeWarrior-debug/perspectize/backend/internal/core/domain"
	"github.com/CodeWarrior-debug/perspectize/backend/internal/core/services"
)

// A plan item that attaches content requires the content to be readable by the
// actor. An unreadable row answers exactly as a missing one does.

const (
	todoVisContentID = 42
	todoVisOwner     = 1
	todoVisOther     = 2
)

func todoVisContent(owner int, privacy domain.Privacy) *domain.Content {
	return &domain.Content{ID: todoVisContentID, ContentType: domain.ContentTypeClaim, AddedByUserID: owner, Privacy: privacy}
}

func TestCreateUserTodo_ContentMustBeReadableByActor(t *testing.T) {
	cases := []struct {
		name    string
		row     *domain.Content
		actor   int
		wantErr error
	}{
		{"missing content answers not found", nil, todoVisOwner, domain.ErrContentNotFound},
		{"another user's private content answers not found", todoVisContent(todoVisOther, domain.PrivacyPrivate), todoVisOwner, domain.ErrContentNotFound},
		{"the actor's own private content is attachable", todoVisContent(todoVisOwner, domain.PrivacyPrivate), todoVisOwner, nil},
		{"another user's public content is attachable", todoVisContent(todoVisOther, domain.PrivacyPublic), todoVisOwner, nil},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			lookups := 0
			created := false
			todos := &mockUserTodoRepo{createFn: func(_ context.Context, todo *domain.UserTodo) (*domain.UserTodo, error) {
				created = true
				c := *todo
				c.ID = 100
				return &c, nil
			}}
			svc := services.NewUserTodoService(todos, &mockUserTodoListRepo{}, &mockTodoActionRepo{}, contentFixture(tc.row, &lookups))

			_, err := svc.CreateUserTodo(context.Background(), tc.actor, domain.CreateUserTodoInput{
				ContentID: intPtr(todoVisContentID),
				ActionID:  todoPresetConsume.ID,
			})

			assert.Equal(t, 1, lookups, "the content is looked up exactly once")
			if tc.wantErr != nil {
				require.ErrorIs(t, err, tc.wantErr)
				assert.False(t, created, "a refused create writes nothing")
				return
			}
			require.NoError(t, err)
			assert.True(t, created)
		})
	}
}

func TestCreateUserTodo_NamedTodoWithoutContentLooksUpNothing(t *testing.T) {
	lookups := 0
	svc := services.NewUserTodoService(&mockUserTodoRepo{}, &mockUserTodoListRepo{}, &mockTodoActionRepo{},
		contentFixture(todoVisContent(todoVisOther, domain.PrivacyPrivate), &lookups))

	_, err := svc.CreateUserTodo(context.Background(), todoVisOwner, domain.CreateUserTodoInput{
		Name:     strPtr("read the book"),
		ActionID: todoPresetConsume.ID,
	})

	require.NoError(t, err)
	assert.Equal(t, 0, lookups, "no content id means no content lookup")
}

// existingTodoOf returns the stored todo the update tests start from: owned by
// todoVisOwner, attached to content 5, public.
func existingTodoOf(todos *mockUserTodoRepo, written *bool) *mockUserTodoRepo {
	todos.getByIDFn = func(_ context.Context, _ int) (*domain.UserTodo, error) {
		return ownedTodo(todoVisOwner, domain.PrivacyPublic), nil
	}
	todos.updateFn = func(_ context.Context, todo *domain.UserTodo, _ int) (*domain.UserTodo, error) {
		*written = true
		return todo, nil
	}
	return todos
}

func TestUpdateUserTodo_RepointRequiresReadableContent(t *testing.T) {
	cases := []struct {
		name    string
		row     *domain.Content
		wantErr error
	}{
		{"missing content answers not found", nil, domain.ErrContentNotFound},
		{"another user's private content answers not found", todoVisContent(todoVisOther, domain.PrivacyPrivate), domain.ErrContentNotFound},
		{"the owner's private content is attachable", todoVisContent(todoVisOwner, domain.PrivacyPrivate), nil},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			lookups := 0
			written := false
			svc := services.NewUserTodoService(existingTodoOf(&mockUserTodoRepo{}, &written), &mockUserTodoListRepo{},
				&mockTodoActionRepo{}, contentFixture(tc.row, &lookups))

			_, err := svc.UpdateUserTodo(context.Background(), todoVisOwner, domain.UpdateUserTodoInput{
				ID:        10,
				ContentID: intPtr(todoVisContentID),
			})

			assert.Equal(t, 1, lookups, "a changed content id is looked up exactly once")
			if tc.wantErr != nil {
				require.ErrorIs(t, err, tc.wantErr)
				assert.False(t, written, "a refused re-point writes nothing")
				return
			}
			require.NoError(t, err)
			assert.True(t, written)
		})
	}
}

// An update that keeps the stored content id is not a new attachment, so the
// content isn't re-checked, even if the owner has since made it private.
func TestUpdateUserTodo_UnchangedContentIsNotRechecked(t *testing.T) {
	lookups := 0
	written := false
	// ownedTodo is attached to content 5; the row is now another user's private content.
	stale := &domain.Content{ID: 5, AddedByUserID: todoVisOther, Privacy: domain.PrivacyPrivate}
	svc := services.NewUserTodoService(existingTodoOf(&mockUserTodoRepo{}, &written), &mockUserTodoListRepo{},
		&mockTodoActionRepo{}, contentFixture(stale, &lookups))

	_, err := svc.UpdateUserTodo(context.Background(), todoVisOwner, domain.UpdateUserTodoInput{
		ID:        10,
		ContentID: intPtr(5),
		Name:      strPtr("still about it"),
	})

	require.NoError(t, err)
	assert.True(t, written)
	assert.Equal(t, 0, lookups, "an unchanged content id costs no lookup")
}

func TestUpdateUserTodo_ClearingContentLooksUpNothing(t *testing.T) {
	lookups := 0
	written := false
	svc := services.NewUserTodoService(existingTodoOf(&mockUserTodoRepo{}, &written), &mockUserTodoListRepo{},
		&mockTodoActionRepo{}, contentFixture(nil, &lookups))

	_, err := svc.UpdateUserTodo(context.Background(), todoVisOwner, domain.UpdateUserTodoInput{
		ID:             10,
		ClearContentID: true,
		Name:           strPtr("free text now"),
	})

	require.NoError(t, err)
	assert.True(t, written)
	assert.Equal(t, 0, lookups, "clearing the content id costs no lookup")
}
