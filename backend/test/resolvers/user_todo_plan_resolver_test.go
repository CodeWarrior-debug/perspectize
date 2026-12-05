package resolvers_test

// myTodosByContent through the GraphQL layer. The viewer is the authenticated
// caller and the only owner the query can name: a signed-out caller gets [],
// each signed-in viewer gets exactly their own rows on the content (PRIVATE
// ones included) and never another user's. More than the cap is rejected.

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http/httptest"
	"strconv"
	"strings"
	"testing"

	"github.com/99designs/gqlgen/graphql/handler"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/CodeWarrior-debug/perspectize/backend/internal/adapters/graphql/directives"
	"github.com/CodeWarrior-debug/perspectize/backend/internal/adapters/graphql/generated"
	"github.com/CodeWarrior-debug/perspectize/backend/internal/adapters/graphql/resolvers"
	"github.com/CodeWarrior-debug/perspectize/backend/internal/core/domain"
	"github.com/CodeWarrior-debug/perspectize/backend/internal/core/services"
)

// planServer is utServer with a content row (ID 11, PUBLIC) that the plan
// fixture's todos sit on. The wiring otherwise matches utServer.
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
	return httptest.NewServer(utWithViewer(viewer, srv))
}

// planFixture puts every fixture todo on content 11.
func planFixture() utFixture {
	fx := newUTFixture()
	for _, td := range fx.todos.todos {
		td.ContentID = intPtr(11)
	}
	return fx
}

// planQuery renders myTodosByContent for the given ids.
func planQuery(contentIDs []int) string {
	ids := make([]string, 0, len(contentIDs))
	for _, id := range contentIDs {
		ids = append(ids, strconv.Itoa(id))
	}
	return fmt.Sprintf(`{ myTodosByContent(contentIds: [%s]) { id } }`, strings.Join(ids, ","))
}

// planMyTodoIDs runs myTodosByContent(contentIds) as the given viewer and returns
// the todo ids in response order.
func planMyTodoIDs(t *testing.T, viewer int, contentIDs ...int) []int {
	t.Helper()
	srv := planServer(t, planFixture(), viewer)
	t.Cleanup(srv.Close)

	res := utQuery(t, srv, planQuery(contentIDs))
	require.Empty(t, res.Errors)

	var data struct {
		MyTodosByContent []struct {
			ID string `json:"id"`
		} `json:"myTodosByContent"`
	}
	require.NoError(t, json.Unmarshal(res.Data, &data))
	ids := []int{}
	for _, td := range data.MyTodosByContent {
		id, err := strconv.Atoi(td.ID)
		require.NoError(t, err)
		ids = append(ids, id)
	}
	return ids
}

// Signed out gets an empty list, never null and never another user's rows.
func TestMyTodosByContent_SignedOutIsEmpty(t *testing.T) {
	assert.Empty(t, planMyTodoIDs(t, 0, 11))
}

// Alice (1) sees her PUBLIC todo, her PRIVATE todo and her listed todo, and none
// of Bob's rows, PUBLIC or PRIVATE. Duplicate and non-positive ids change nothing.
func TestMyTodosByContent_OwnerSeesOnlyOwnRows(t *testing.T) {
	assert.Equal(t, []int{1, 2, 10}, planMyTodoIDs(t, 1, 11))
	assert.Equal(t, []int{1, 2, 10}, planMyTodoIDs(t, 1, 11, 11, 0, -3))
}

// Bob (2) sees his own two rows, including his PRIVATE one, and none of Alice's.
func TestMyTodosByContent_OtherOwnerSeesOnlyTheirRows(t *testing.T) {
	assert.Equal(t, []int{3, 4}, planMyTodoIDs(t, 2, 11))
}

// A signed-in viewer with no todos on the row gets an empty list.
func TestMyTodosByContent_NoTodosIsEmpty(t *testing.T) {
	assert.Empty(t, planMyTodoIDs(t, 3, 11))
}

// More than the cap is an error, never a truncated list.
func TestMyTodosByContent_OverCapIsRejected(t *testing.T) {
	srv := planServer(t, planFixture(), 1)
	t.Cleanup(srv.Close)

	ids := make([]int, 0, 201)
	for i := 1; i <= 201; i++ {
		ids = append(ids, i)
	}
	res := utQuery(t, srv, planQuery(ids))
	require.NotEmpty(t, res.Errors)
	assert.Contains(t, res.Errors[0].Message, "at most 200 content ids")
}
