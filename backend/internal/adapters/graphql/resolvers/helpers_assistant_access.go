package resolvers

import (
	"context"

	"github.com/CodeWarrior-debug/perspectize/backend/internal/adapters/auth"
	"github.com/CodeWarrior-debug/perspectize/backend/internal/core/domain"
)

// assistantActor returns the signed-in user when their role may use the
// assistant (testers and above), and domain.ErrForbidden for everyone else.
// Every assistant resolver calls it, so the frontend hiding the panel is never
// the only guard.
func assistantActor(ctx context.Context) (*domain.AuthenticatedUser, error) {
	actor, ok := auth.ForContext(ctx)
	if !ok || !actor.Role.CanPreview() {
		return nil, domain.ErrForbidden
	}
	return actor, nil
}
