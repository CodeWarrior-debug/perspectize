package services

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/CodeWarrior-debug/perspectize/backend/internal/core/domain"
)

// --- helpers -----------------------------------------------------------------

// canViewUserTodoRow reports whether a todo or list is visible: PUBLIC rows are
// visible to everyone, PRIVATE rows only to their owner.
func canViewUserTodoRow(privacy domain.Privacy, ownerID int, viewerID *int) bool {
	viewer := 0
	if viewerID != nil {
		viewer = *viewerID
	}
	return domain.Audience{Privacy: privacy, OwnerID: ownerID}.ReadableBy(viewer)
}

// emptyUserTodoPage is the page returned for a list the viewer may not see.
func emptyUserTodoPage(includeTotalCount bool) *domain.PaginatedUserTodos {
	page := &domain.PaginatedUserTodos{Items: []*domain.UserTodo{}}
	if includeTotalCount {
		zero := 0
		page.TotalCount = &zero
	}
	return page
}

// notOwnedUserTodoError answers a write on a row the actor doesn't own. A PUBLIC
// row is visible to the actor, so the refusal is ErrForbidden. A PRIVATE row
// answers ErrNotFound, so its id isn't confirmed to exist.
func notOwnedUserTodoError(privacy domain.Privacy) error {
	if err := domain.NonOwnerWriteError(privacy); errors.Is(err, domain.ErrForbidden) {
		return fmt.Errorf("%w: you can only modify your own items", domain.ErrForbidden)
	}
	return domain.ErrNotFound
}

// mergeUserTodoUpdate applies the set fields of input onto todo. Nil fields are
// left alone; Clear* fields reset their paired value. Text and dates are
// normalized here, so validation sees the final state.
func mergeUserTodoUpdate(todo *domain.UserTodo, input domain.UpdateUserTodoInput) {
	if input.ClearContentID {
		todo.ContentID = nil
	} else if input.ContentID != nil {
		todo.ContentID = input.ContentID
	}
	if input.ClearName {
		todo.Name = nil
	} else if input.Name != nil {
		todo.Name = normalizeTodoName(input.Name)
	}
	if input.ActionID != nil {
		todo.ActionID = *input.ActionID
	}
	if input.ClearPriority {
		todo.Priority = nil
	} else if input.Priority != nil {
		todo.Priority = input.Priority
	}
	if input.Status != nil {
		todo.Status = *input.Status
	}
	if input.PercentComplete != nil {
		todo.PercentComplete = *input.PercentComplete
	}
	if input.ClearStartDate {
		todo.StartDate = nil
	} else if input.StartDate != nil {
		todo.StartDate = dateOnly(input.StartDate)
	}
	if input.ClearEndDate {
		todo.EndDate = nil
	} else if input.EndDate != nil {
		todo.EndDate = dateOnly(input.EndDate)
	}
	if input.ClearDueDate {
		todo.DueDate = nil
	} else if input.DueDate != nil {
		todo.DueDate = dateOnly(input.DueDate)
	}
	if input.ClearComments {
		todo.Comments = nil
	} else if input.Comments != nil {
		todo.Comments = sanitizeTodoComments(input.Comments)
	}
	if input.Privacy != nil {
		todo.Privacy = *input.Privacy
	}
}

// validateUserTodo checks the rules that need no lookup: rating and percent
// ranges, a known status, content-or-name, and the name length.
func validateUserTodo(todo *domain.UserTodo) error {
	if !domain.ValidateRating(todo.Priority) {
		return fmt.Errorf("%w: priority %d", domain.ErrInvalidRating, *todo.Priority)
	}
	if todo.PercentComplete < 0 || todo.PercentComplete > 100 {
		return fmt.Errorf("%w: percent complete %d", domain.ErrInvalidPercent, todo.PercentComplete)
	}
	if !isKnownUserTodoStatus(todo.Status) {
		return fmt.Errorf("%w: unknown status %q", domain.ErrInvalidInput, todo.Status)
	}
	if todo.ContentID == nil && todo.Name == nil {
		return fmt.Errorf("%w: a todo needs content or a name", domain.ErrInvalidInput)
	}
	if todo.Name != nil && utf8.RuneCountInString(*todo.Name) > userTodoNameMaxLen {
		return fmt.Errorf("%w: name must be %d characters or less", domain.ErrInvalidInput, userTodoNameMaxLen)
	}
	return nil
}

// isKnownUserTodoStatus reports whether status is one of the four statuses.
func isKnownUserTodoStatus(status domain.UserTodoStatus) bool {
	for _, known := range []domain.UserTodoStatus{
		domain.UserTodoStatusNotStarted,
		domain.UserTodoStatusInProgress,
		domain.UserTodoStatusDone,
		domain.UserTodoStatusDropped,
	} {
		if status == known {
			return true
		}
	}
	return false
}

// applyStatusStartDate fills start_date with today (UTC) when the todo has just
// become IN_PROGRESS and has no start date. wasInProgress is the status before
// this write; an already in-progress todo keeps whatever start date it has.
func applyStatusStartDate(todo *domain.UserTodo, wasInProgress bool, now time.Time) {
	if todo.Status != domain.UserTodoStatusInProgress || wasInProgress || todo.StartDate != nil {
		return
	}
	today := dateOnly(&now)
	todo.StartDate = today
}

// requireUsableAction checks that the action exists and is a preset or the
// actor's own. A missing action and someone else's custom action both answer
// ErrInvalidInput.
func (s *UserTodoService) requireUsableAction(ctx context.Context, actorUserID, actionID int) error {
	action, err := s.actions.GetByID(ctx, actionID)
	if err != nil {
		if errors.Is(err, domain.ErrNotFound) {
			return fmt.Errorf("%w: action %d not found", domain.ErrInvalidInput, actionID)
		}
		return fmt.Errorf("failed to get todo action: %w", err)
	}
	if action.UserID != nil && *action.UserID != actorUserID {
		return fmt.Errorf("%w: action %d not found", domain.ErrInvalidInput, actionID)
	}
	return nil
}

// requireReadableTodoContent answers domain.ErrContentNotFound unless the content
// exists and actorUserID may read it. A private row someone else owns answers the
// same as a missing one, so the content id's existence isn't disclosed.
func (s *UserTodoService) requireReadableTodoContent(ctx context.Context, actorUserID, contentID int) error {
	content, err := s.contents.GetByID(ctx, contentID)
	if err != nil {
		if errors.Is(err, domain.ErrNotFound) {
			return domain.ErrContentNotFound
		}
		return fmt.Errorf("failed to get content: %w", err)
	}
	if !content.VisibleTo(actorUserID) {
		return domain.ErrContentNotFound
	}
	return nil
}

// placeInList assigns todo to listID and appends it at the end of that list.
// The actor must own the list. Someone else's PUBLIC list is ErrForbidden and
// their PRIVATE one is ErrNotFound, so a private list id isn't confirmed to
// exist; a missing list is ErrNotFound.
func (s *UserTodoService) placeInList(ctx context.Context, actorUserID int, todo *domain.UserTodo, listID int) error {
	list, err := s.lists.GetByID(ctx, listID)
	if err != nil {
		return fmt.Errorf("failed to get user todo list: %w", err)
	}
	if list.UserID != actorUserID {
		return notOwnedUserTodoError(list.Privacy)
	}
	position, err := s.todos.NextListPosition(ctx, listID)
	if err != nil {
		return fmt.Errorf("failed to get next list position: %w", err)
	}
	todo.ListID = &listID
	todo.ListPosition = &position
	return nil
}

// lookupTodoActionByKey returns the action with key, or nil when there is none.
// A nil ownerID looks up presets.
func (s *UserTodoService) lookupTodoActionByKey(ctx context.Context, ownerID *int, key string) (*domain.TodoAction, error) {
	action, err := s.actions.GetByKey(ctx, ownerID, key)
	if err != nil {
		if errors.Is(err, domain.ErrNotFound) {
			return nil, nil
		}
		return nil, fmt.Errorf("failed to look up todo action: %w", err)
	}
	return action, nil
}

// todoActionKey is the stable machine key for a label: lowercase, with runs of
// whitespace collapsed to one space.
func todoActionKey(label string) string {
	return strings.ToLower(strings.Join(strings.Fields(label), " "))
}

// normalizeTodoName trims the name. A blank name becomes nil.
func normalizeTodoName(name *string) *string {
	if name == nil {
		return nil
	}
	trimmed := strings.TrimSpace(*name)
	if trimmed == "" {
		return nil
	}
	return &trimmed
}

// normalizeUserTodoListName trims a list name and checks its length.
func normalizeUserTodoListName(name string) (string, error) {
	trimmed := strings.TrimSpace(name)
	if trimmed == "" {
		return "", fmt.Errorf("%w: list name is required", domain.ErrInvalidInput)
	}
	if utf8.RuneCountInString(trimmed) > userTodoListNameMaxLen {
		return "", fmt.Errorf("%w: list name must be %d characters or less", domain.ErrInvalidInput, userTodoListNameMaxLen)
	}
	return trimmed, nil
}

// sanitizeTodoComments runs the comments through the review policy. Comments
// that are blank after sanitizing are stored as nil.
func sanitizeTodoComments(comments *string) *string {
	if comments == nil {
		return nil
	}
	clean := sanitizeReview(*comments)
	if strings.TrimSpace(clean) == "" {
		return nil
	}
	return &clean
}

// dateOnly keeps the calendar date of t and drops the time of day. Date
// columns store the day the caller meant. A nil t stays nil.
func dateOnly(t *time.Time) *time.Time {
	if t == nil {
		return nil
	}
	y, m, d := t.Date()
	out := time.Date(y, m, d, 0, 0, 0, 0, time.UTC)
	return &out
}

// positiveIDs drops ids that are not positive. Batch lookups never query for
// an impossible id.
func positiveIDs(ids []int) []int {
	valid := make([]int, 0, len(ids))
	for _, id := range ids {
		if id > 0 {
			valid = append(valid, id)
		}
	}
	return valid
}
