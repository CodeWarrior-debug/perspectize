package resolvers_test

// Content.myTodos through the GraphQL layer. The viewer is the authenticated
// caller and the only owner the field can name: a signed-out caller gets null,
// each signed-in viewer gets exactly their own rows on the content (PRIVATE
// ones included) and never another user's.

import (
	"context"
	"encoding/json"
	"net/http/httptest"
	"strconv"
	"testing"

	"github.com/99designs/gqlgen/graphql/handler"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/CodeWarrior-debug/perspectize/backend/internal/adapters/graphql/dataloader"
	"github.com/CodeWarrior-debug/perspectize/backend/internal/adapters/graphql/directives"
	"github.com/CodeWarrior-debug/perspectize/backend/internal/adapters/graphql/generated"
	"github.com/CodeWarrior-debug/perspectize/backend/internal/adapters/graphql/resolvers"
	"github.com/CodeWarrior-debug/perspectize/backend/internal/core/domain"
	"github.com/CodeWarrior-debug/perspectize/backend/internal/core/services"
)

// planServer is utServer with a content row (ID 11, PUBLIC) that myTodos can
// hang off. The wiring otherwise matches utServer.
func planServer(t *testing.T, fx utFixture, viewer int) *httptest.Server {
	t.Helper()
	userRepo := &mockUserRepository{getByIDFn: func(_ context.Context, id int) (*domain.User, error) {
		name, ok := utUsernames[id]
		if !ok {
			return nil, domain.ErrNotFound
		}
		return &domain.User{ID: id, Username: name, Active: true, Role: domain.UserRoleDefault}, nil
	}}
	contentRepo := &mockContentRepository{getByIDFn: func(_ context.Context, id int) (*domain.Content, error) {
		if id != 11 {
			return nil, domain.ErrNotFound
		}
		return &domain.Content{ID: 11, Name: "plan content", AddedByUserID: 1, Privacy: domain.PrivacyPublic}, nil
	}}
	perspectiveRepo := &mockPerspectiveRepository{}
	contentService := services.NewContentService(contentRepo, &mockYouTubeClient{}, nil)
	userService := services.NewUserService(userRepo, contentRepo, perspectiveRepo, nil, nil, nil)
	perspectiveService := services.NewPerspectiveService(perspectiveRepo, userRepo)
	categoryService := services.NewCategoryService(&mockCategoryRepository{}, contentRepo, &mockWikidataClient{})
	todoService := services.NewUserTodoService(fx.todos, fx.lists, fx.actions)

	resolver := resolvers.NewResolver(contentService, userService, perspectiveService, categoryService, todoService, nil, nil)
	directiveRoot := directives.NewDirectiveRoot(contentService, perspectiveService)
	srv := handler.NewDefaultServer(generated.NewExecutableSchema(generated.Config{
		Resolvers: resolver,
		Directives: generated.DirectiveRoot{
			Auth:  directiveRoot.Auth,
			Owner: directiveRoot.Owner,
		},
	}))

	loaders := dataloader.Middleware(dataloader.Services{
		User:     userService,
		Content:  contentService,
		UserTodo: todoService,
	})
	return httptest.NewServer(loaders(utWithViewer(viewer, srv)))
}

// planMyTodoIDs queries contentByID(11).myTodos as the given viewer and returns
// the todo ids in response order. It returns nil when the field is null.
func planMyTodoIDs(t *testing.T, viewer int) ([]int, bool) {
	t.Helper()
	srv := planServer(t, planFixture(), viewer)
	t.Cleanup(srv.Close)

	res := utQuery(t, srv, `{ contentByID(id: "11") { id myTodos { id } } }`)
	require.Empty(t, res.Errors)

	var data struct {
		ContentByID *struct {
			MyTodos *[]struct {
				ID string `json:"id"`
			} `json:"myTodos"`
		} `json:"contentByID"`
	}
	require.NoError(t, json.Unmarshal(res.Data, &data))
	require.NotNil(t, data.ContentByID, "content 11 should be readable")
	if data.ContentByID.MyTodos == nil {
		return nil, false
	}
	ids := []int{}
	for _, td := range *data.ContentByID.MyTodos {
		id, err := strconv.Atoi(td.ID)
		require.NoError(t, err)
		ids = append(ids, id)
	}
	return ids, true
}

// planFixture puts every fixture todo on content 11.
func planFixture() utFixture {
	fx := newUTFixture()
	for _, td := range fx.todos.todos {
		td.ContentID = intPtr(11)
	}
	return fx
}

func TestContentMyTodos_SignedOutIsNull(t *testing.T) {
	ids, present := planMyTodoIDs(t, 0)
	assert.False(t, present, "signed-out viewers get null, not an empty list")
	assert.Nil(t, ids)
}

// Alice (1) sees her PUBLIC todo, her PRIVATE todo and her listed todo, and none
// of Bob's rows, PUBLIC or PRIVATE.
func TestContentMyTodos_OwnerSeesOnlyOwnRows(t *testing.T) {
	ids, present := planMyTodoIDs(t, 1)
	require.True(t, present)
	assert.Equal(t, []int{1, 2, 10}, ids)
}

// Bob (2) sees his own two rows, including his PRIVATE one, and none of Alice's.
func TestContentMyTodos_OtherOwnerSeesOnlyTheirRows(t *testing.T) {
	ids, present := planMyTodoIDs(t, 2)
	require.True(t, present)
	assert.Equal(t, []int{3, 4}, ids)
}

// A signed-in viewer with no todos on the row gets an empty list, not null.
func TestContentMyTodos_NoTodosIsEmptyList(t *testing.T) {
	ids, present := planMyTodoIDs(t, 3)
	require.True(t, present)
	assert.Empty(t, ids)
}
