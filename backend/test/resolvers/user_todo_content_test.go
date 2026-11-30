package resolvers_test

// A todo's content is shown only to a viewer who can read it. Content can turn
// private after a todo is attached, so the read has to follow the current row.

import (
	"context"
	"encoding/json"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/CodeWarrior-debug/perspectize/backend/internal/core/domain"
)

const utContentOwner = 3

// utContentRow serves content 9, owned by utContentOwner, at the privacy the
// test sets through *privacy. Any other id is missing.
func utContentRow(privacy *domain.Privacy) *mockContentRepository {
	return &mockContentRepository{
		getByIDFn: func(_ context.Context, id int) (*domain.Content, error) {
			if id != 9 {
				return nil, domain.ErrNotFound
			}
			return &domain.Content{ID: 9, ContentType: domain.ContentTypeClaim, AddedByUserID: utContentOwner, Privacy: *privacy}, nil
		},
	}
}

// utTodoWithContent is the id and content of userTodoByID, where content is null
// when the viewer can't read it.
type utTodoWithContent struct {
	ID      string `json:"id"`
	Content *struct {
		ID string `json:"id"`
	} `json:"content"`
}

// readTodo1 reads todo 1 as the given viewer (0 = anonymous).
func readTodo1(t *testing.T, fx utFixture, viewer int) utTodoWithContent {
	t.Helper()
	srv := utServer(t, fx, viewer)
	defer srv.Close()
	resp := utQuery(t, srv, `{ userTodoByID(id: "1") { id content { id } } }`)
	require.Empty(t, resp.Errors)
	var data struct {
		UserTodoByID utTodoWithContent `json:"userTodoByID"`
	}
	require.NoError(t, json.Unmarshal(resp.Data, &data))
	return data.UserTodoByID
}

func TestUserTodoContent_FollowsCurrentPrivacyForEachViewer(t *testing.T) {
	privacy := domain.PrivacyPublic
	fx := newUTFixture()
	fx.todos.todos[0].ContentID = intPtr(9) // todo 1, alice, PUBLIC
	fx.contents = utContentRow(&privacy)

	// Public content is shown to everyone.
	for _, viewer := range []int{0, 2, 1, utContentOwner} {
		got := readTodo1(t, fx, viewer)
		require.NotNil(t, got.Content, "public content is shown to viewer %d", viewer)
		assert.Equal(t, "9", got.Content.ID)
	}

	// Once the content is private, only its owner reads it. The todo's own owner
	// (alice) gets null too: the content is not theirs.
	privacy = domain.PrivacyPrivate
	for _, viewer := range []int{0, 2, 1} {
		got := readTodo1(t, fx, viewer)
		assert.Equal(t, "1", got.ID, "the todo itself stays readable")
		assert.Nil(t, got.Content, "private content of another user is null for viewer %d", viewer)
	}
	got := readTodo1(t, fx, utContentOwner)
	require.NotNil(t, got.Content, "the content owner still reads it")
	assert.Equal(t, "9", got.Content.ID)
}

// Creating a todo about content the actor can't read answers the same as
// creating one about content that doesn't exist, and writes nothing.
func TestCreateUserTodo_UnreadableContentAnswersLikeMissing(t *testing.T) {
	privacy := domain.PrivacyPrivate
	fx := newUTFixture()
	fx.contents = utContentRow(&privacy)
	srv := utServer(t, fx, 2)
	defer srv.Close()

	unreadable := utQuery(t, srv, `mutation { createUserTodo(input: { contentId: 9, actionId: 1 }) { id } }`)
	missing := utQuery(t, srv, `mutation { createUserTodo(input: { contentId: 404, actionId: 1 }) { id } }`)

	require.Len(t, unreadable.Errors, 1)
	require.Len(t, missing.Errors, 1)
	assert.Equal(t, "content not found", missing.Errors[0].Message)
	assert.Equal(t, missing.Errors[0].Message, unreadable.Errors[0].Message)
	assert.Equal(t, 0, fx.todos.writes, "a refused create writes nothing")
}
