package services

import (
	"time"

	"github.com/CodeWarrior-debug/perspectize/backend/internal/core/ports/repositories"
	portservices "github.com/CodeWarrior-debug/perspectize/backend/internal/core/ports/services"
)

// UserTodoService implements the plan: todos, their named lists and the action
// picker. Writes take the actor's id and check ownership here, and the
// repositories repeat the check in their owner-scoped SQL.
type UserTodoService struct {
	todos   repositories.UserTodoRepository
	lists   repositories.UserTodoListRepository
	actions repositories.TodoActionRepository
	now     func() time.Time
}

// Compile-time interface check
var _ portservices.UserTodoService = (*UserTodoService)(nil)

// UserTodoServiceOption configures a UserTodoService when it is constructed.
type UserTodoServiceOption func(*UserTodoService)

// WithUserTodoClock sets the clock that stamps a todo's status start dates.
// Without it the service reads the wall clock.
func WithUserTodoClock(now func() time.Time) UserTodoServiceOption {
	return func(s *UserTodoService) { s.now = now }
}

// NewUserTodoService creates a new user todo service
func NewUserTodoService(
	todos repositories.UserTodoRepository,
	lists repositories.UserTodoListRepository,
	actions repositories.TodoActionRepository,
	opts ...UserTodoServiceOption,
) *UserTodoService {
	s := &UserTodoService{todos: todos, lists: lists, actions: actions, now: time.Now}
	for _, opt := range opts {
		opt(s)
	}
	return s
}
