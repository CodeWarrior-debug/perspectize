package services_test

import (
	"context"
	"testing"

	"github.com/CodeWarrior-debug/perspectize/backend/internal/core/domain"
	portservices "github.com/CodeWarrior-debug/perspectize/backend/internal/core/ports/services"
	"github.com/CodeWarrior-debug/perspectize/backend/internal/core/services"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// A write by an actor other than the input's owner is refused before any repository is touched.
func TestPerspectiveCreate_ActorMismatchIsForbidden(t *testing.T) {
	svc := services.NewPerspectiveService(nil, nil)

	_, err := svc.Create(context.Background(), portservices.CreatePerspectiveInput{UserID: 1}, 2)

	require.ErrorIs(t, err, domain.ErrForbidden)
}

func TestPerspectiveCreate_NonPositiveActorIsInvalid(t *testing.T) {
	svc := services.NewPerspectiveService(nil, nil)

	_, err := svc.Create(context.Background(), portservices.CreatePerspectiveInput{UserID: 0}, 0)

	require.ErrorIs(t, err, domain.ErrInvalidInput)
}

func TestCreateFromPassage_ActorMismatchIsForbidden(t *testing.T) {
	svc := services.NewContentService(&mockContentRepository{}, &mockYouTubeClient{}, nil,
		services.WithBibleReference(&mockBibleReferenceRepo{books: testBibleBooks()}))

	_, err := svc.CreateFromPassage(context.Background(), portservices.CreatePassageInput{
		BookID: 1, StartChapter: 1, StartVerse: 1, EndChapter: 1, EndVerse: 1, UserID: 1,
	}, 2)

	require.ErrorIs(t, err, domain.ErrForbidden)
}

func TestSetPassageDisplayTitle_UnauthenticatedActorIsForbidden(t *testing.T) {
	svc := services.NewContentService(nil, nil, nil)

	_, err := svc.SetPassageDisplayTitle(context.Background(), 1, "Creation", 0)

	require.ErrorIs(t, err, domain.ErrForbidden)
}

func TestClearPassageDisplayTitle_NonAdminIsForbidden(t *testing.T) {
	svc := services.NewContentService(nil, nil, nil)

	for _, actor := range []*domain.AuthenticatedUser{
		nil,
		{ID: 1, Role: domain.UserRoleDefault},
	} {
		_, err := svc.ClearPassageDisplayTitle(context.Background(), 1, actor)
		assert.ErrorIs(t, err, domain.ErrForbidden)
	}
}
