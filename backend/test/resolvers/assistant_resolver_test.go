package resolvers_test

import (
	"context"
	"testing"
	"time"

	"github.com/CodeWarrior-debug/perspectize/backend/internal/adapters/auth"
	"github.com/CodeWarrior-debug/perspectize/backend/internal/adapters/graphql/model"
	"github.com/CodeWarrior-debug/perspectize/backend/internal/adapters/graphql/resolvers"
	"github.com/CodeWarrior-debug/perspectize/backend/internal/core/domain"
	portservices "github.com/CodeWarrior-debug/perspectize/backend/internal/core/ports/services"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// testerCtx signs in a tester, the lowest role that may use the assistant.
func testerCtx(userID int) context.Context {
	return roleCtx(userID, domain.UserRoleTester)
}

func roleCtx(userID int, role domain.UserRole) context.Context {
	return auth.WithAuthenticatedUser(context.Background(), &domain.AuthenticatedUser{ID: userID, Role: role})
}

// fakeAssistant streams scripted events, or returns an error from Ask.
type fakeAssistant struct {
	events   []domain.AssistantEvent
	err      error
	gotUser  int
	gotMsg   string
	gotPage  string
	holdOpen bool // keep the stream open until ctx is cancelled
}

var _ portservices.AssistantService = (*fakeAssistant)(nil)

func (f *fakeAssistant) Ask(ctx context.Context, userID int, message, page string) (<-chan domain.AssistantEvent, error) {
	f.gotUser, f.gotMsg, f.gotPage = userID, message, page
	if f.err != nil {
		return nil, f.err
	}
	ch := make(chan domain.AssistantEvent)
	go func() {
		defer close(ch)
		for _, e := range f.events {
			select {
			case ch <- e:
			case <-ctx.Done():
				return
			}
		}
		if f.holdOpen {
			<-ctx.Done()
		}
	}()
	return ch, nil
}

func assistantResolver(a portservices.AssistantService) *resolvers.Resolver {
	r := resolvers.NewResolver(nil, nil, nil, nil, nil, nil, nil)
	r.Assistant = a
	return r
}

func collect(t *testing.T, ch <-chan model.AssistantEvent) []model.AssistantEvent {
	t.Helper()
	var out []model.AssistantEvent
	timeout := time.After(2 * time.Second)
	for {
		select {
		case e, ok := <-ch:
			if !ok {
				return out
			}
			out = append(out, e)
		case <-timeout:
			t.Fatal("subscription did not complete")
		}
	}
}

func TestAssistantReply_MapsEventsToUnion(t *testing.T) {
	fake := &fakeAssistant{events: []domain.AssistantEvent{
		{Kind: domain.AssistantEventTool, ToolName: "read_guide"},
		{Kind: domain.AssistantEventText, Text: "Open **Compare** [compare.pick-two]."},
		{Kind: domain.AssistantEventDone, Stop: "end", Citations: []string{"compare.pick-two"}, InputTokens: 100, OutputTokens: 20},
	}}
	page := "compare"
	ch, err := assistantResolver(fake).Subscription().AssistantReply(testerCtx(3),
		model.AssistantAskInput{Message: "How do I compare?", Page: &page})
	require.NoError(t, err)
	got := collect(t, ch)

	assert.Equal(t, 3, fake.gotUser)
	assert.Equal(t, "How do I compare?", fake.gotMsg)
	assert.Equal(t, "compare", fake.gotPage)
	require.Len(t, got, 3)
	assert.Equal(t, &model.AssistantToolActivity{Name: "read_guide"}, got[0])
	assert.Equal(t, &model.AssistantTextDelta{Text: "Open **Compare** [compare.pick-two]."}, got[1])
	assert.Equal(t, &model.AssistantDone{Stop: "end", Citations: []string{"compare.pick-two"}, InputTokens: 100, OutputTokens: 20}, got[2])
}

func TestAssistantReply_ErrorEventAndNilCitations(t *testing.T) {
	fake := &fakeAssistant{events: []domain.AssistantEvent{
		{Kind: domain.AssistantEventError, Message: "try again"},
	}}
	ch, err := assistantResolver(fake).Subscription().AssistantReply(testerCtx(1), model.AssistantAskInput{Message: "q"})
	require.NoError(t, err)
	got := collect(t, ch)
	require.Len(t, got, 1)
	assert.Equal(t, &model.AssistantError{Message: "try again"}, got[0])
	assert.Equal(t, "", fake.gotPage, "nil page becomes empty")

	fake2 := &fakeAssistant{events: []domain.AssistantEvent{{Kind: domain.AssistantEventDone, Stop: "end"}}}
	ch2, err := assistantResolver(fake2).Subscription().AssistantReply(testerCtx(1), model.AssistantAskInput{Message: "q"})
	require.NoError(t, err)
	done := collect(t, ch2)[0].(*model.AssistantDone)
	assert.NotNil(t, done.Citations, "citations is a non-null list in the schema")
}

func TestAssistantReply_Unauthenticated(t *testing.T) {
	_, err := assistantResolver(&fakeAssistant{}).Subscription().AssistantReply(context.Background(), model.AssistantAskInput{Message: "q"})
	assert.ErrorIs(t, err, domain.ErrForbidden)
}

func TestAssistantReply_Disabled(t *testing.T) {
	_, err := assistantResolver(nil).Subscription().AssistantReply(testerCtx(1), model.AssistantAskInput{Message: "q"})
	assert.ErrorIs(t, err, domain.ErrAssistantDisabled)
}

func TestAssistantReply_ServiceErrorsPassThrough(t *testing.T) {
	_, err := assistantResolver(&fakeAssistant{err: domain.ErrAssistantBusy}).Subscription().
		AssistantReply(testerCtx(1), model.AssistantAskInput{Message: "q"})
	assert.ErrorIs(t, err, domain.ErrAssistantBusy)
}

func TestAssistantReply_CancelClosesStream(t *testing.T) {
	fake := &fakeAssistant{holdOpen: true}
	ctx, cancel := context.WithCancel(testerCtx(1))
	ch, err := assistantResolver(fake).Subscription().AssistantReply(ctx, model.AssistantAskInput{Message: "q"})
	require.NoError(t, err)
	cancel()
	collect(t, ch) // must close promptly
}

// fakeTools records the viewer each tool call ran as.
type fakeTools struct {
	gotUser  int
	gotName  string
	gotInput string
	err      error
}

var _ portservices.AssistantToolService = (*fakeTools)(nil)

func (f *fakeTools) Specs() []domain.AssistantToolSpec {
	return []domain.AssistantToolSpec{
		{Name: "read_guide", Description: "Read the guide.", InputSchema: `{"type":"object"}`},
		{Name: "list_perspectives", Description: "Read perspectives.", InputSchema: `{"type":"object"}`, UntrustedContent: true},
	}
}

func (f *fakeTools) Run(_ context.Context, userID int, name, input string) (string, error) {
	f.gotUser, f.gotName, f.gotInput = userID, name, input
	return "result", f.err
}

func toolsResolver(t portservices.AssistantToolService) *resolvers.Resolver {
	r := resolvers.NewResolver(nil, nil, nil, nil, nil, nil, nil)
	r.ToolRunner = t
	return r
}

func TestAssistantTools_ListsSpecs(t *testing.T) {
	got, err := toolsResolver(&fakeTools{}).Query().AssistantTools(testerCtx(1))
	require.NoError(t, err)
	require.Len(t, got, 2)
	assert.Equal(t, &model.AssistantToolSpec{Name: "list_perspectives", Description: "Read perspectives.",
		InputSchema: `{"type":"object"}`, UntrustedContent: true}, got[1])
}

func TestAssistantTools_DisabledIsEmpty(t *testing.T) {
	got, err := toolsResolver(nil).Query().AssistantTools(testerCtx(1))
	require.NoError(t, err)
	assert.NotNil(t, got, "a non-null list in the schema")
	assert.Empty(t, got)
}

func TestRunAssistantTool_RunsAsTheSignedInUser(t *testing.T) {
	fake := &fakeTools{}
	out, err := toolsResolver(fake).Query().RunAssistantTool(testerCtx(7), "list_perspectives", `{"scope":"mine"}`)
	require.NoError(t, err)
	assert.Equal(t, "result", out)
	assert.Equal(t, 7, fake.gotUser)
	assert.Equal(t, "list_perspectives", fake.gotName)
	assert.Equal(t, `{"scope":"mine"}`, fake.gotInput)
}

func TestRunAssistantTool_Errors(t *testing.T) {
	_, err := toolsResolver(&fakeTools{}).Query().RunAssistantTool(context.Background(), "read_guide", `{}`)
	assert.ErrorIs(t, err, domain.ErrForbidden)

	_, err = toolsResolver(nil).Query().RunAssistantTool(testerCtx(1), "read_guide", `{}`)
	assert.ErrorIs(t, err, domain.ErrAssistantToolsDisabled)

	_, err = toolsResolver(&fakeTools{err: domain.ErrAssistantToolUnknown}).Query().RunAssistantTool(testerCtx(1), "x", `{}`)
	assert.ErrorIs(t, err, domain.ErrAssistantToolUnknown)
}

// Every assistant entry point is for testers and above, and a refused call
// never reaches the assistant or a tool.
func TestAssistant_RoleGate(t *testing.T) {
	tests := []struct {
		role    domain.UserRole
		allowed bool
	}{
		{domain.UserRoleAdmin, true},
		{domain.UserRoleTester, true},
		{domain.UserRoleDefault, false},
		{domain.UserRoleSentinel, false},
		{domain.UserRole(""), false},
	}
	for _, tt := range tests {
		t.Run("role "+string(tt.role), func(t *testing.T) {
			ctx := roleCtx(4, tt.role)
			assistant, tools := &fakeAssistant{}, &fakeTools{}

			_, replyErr := assistantResolver(assistant).Subscription().AssistantReply(ctx, model.AssistantAskInput{Message: "q"})
			_, listErr := toolsResolver(tools).Query().AssistantTools(ctx)
			_, runErr := toolsResolver(tools).Query().RunAssistantTool(ctx, "read_guide", `{}`)

			if tt.allowed {
				require.NoError(t, replyErr)
				require.NoError(t, listErr)
				require.NoError(t, runErr)
				assert.Equal(t, 4, assistant.gotUser)
				assert.Equal(t, 4, tools.gotUser)
				return
			}
			assert.ErrorIs(t, replyErr, domain.ErrForbidden)
			assert.ErrorIs(t, listErr, domain.ErrForbidden)
			assert.ErrorIs(t, runErr, domain.ErrForbidden)
			assert.Zero(t, assistant.gotUser, "the assistant was never asked")
			assert.Zero(t, tools.gotUser, "no tool ran")
		})
	}
}
