package services_test

import (
	"context"
	"errors"
	"testing"

	"github.com/CodeWarrior-debug/perspectize/backend/internal/core/domain"
	"github.com/CodeWarrior-debug/perspectize/backend/internal/core/services"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// UpdateByClerkID enforces the same unique constraints as CreateFromClerk,
// ignoring the row being updated so keeping one's own name is never a clash.
func (f *identityUsers) UpdateByClerkID(_ context.Context, clerkID, username, email string) error {
	f.updates++
	var target *domain.User
	for _, r := range f.rows {
		if r.ClerkUserID == clerkID {
			target = r
		}
	}
	if target == nil {
		return domain.ErrNotFound
	}
	for _, r := range f.rows {
		if r != target && r.Username == username {
			return domain.ErrUsernameTaken
		}
	}
	if email != "" {
		for _, r := range f.rows {
			if r != target && r.Email == email {
				return domain.ErrEmailTaken
			}
		}
	}
	target.Username = username
	target.Email = email
	return nil
}

func (f *identityUsers) byClerkID(clerkID string) *domain.User {
	for _, r := range f.rows {
		if r.ClerkUserID == clerkID {
			return r
		}
	}
	return nil
}

func TestSyncProfile_UpdatesUsernameAndEmail(t *testing.T) {
	users := newIdentityUsers(&domain.User{ID: 1, ClerkUserID: "user_alice", Username: "alice.old", Email: "old@example.com", Active: true})

	require.NoError(t, newResolver(users, newDirectory()).SyncProfile(context.Background(), aliceProfile()))
	row := users.byClerkID("user_alice")
	assert.Equal(t, "alice", row.Username)
	assert.Equal(t, "alice@example.com", row.Email)
	assert.Equal(t, 1, users.updates)
}

func TestSyncProfile_UsernameCollisionRetriesWithSuffix(t *testing.T) {
	users := newIdentityUsers(
		&domain.User{ID: 1, ClerkUserID: "user_alice", Username: "alice.old", Email: "alice@example.com", Active: true},
		&domain.User{ID: 2, Username: "alice", Email: "other@example.com", Active: true},
	)
	profile := aliceProfile()

	require.NoError(t, newResolver(users, newDirectory()).SyncProfile(context.Background(), profile))
	assert.Equal(t, profile.DisambiguatedUsername(), users.byClerkID("user_alice").Username)
	assert.Equal(t, 2, users.updates)
}

func TestSyncProfile_SuffixedNameAlsoTakenIsAConflict(t *testing.T) {
	profile := aliceProfile()
	users := newIdentityUsers(
		&domain.User{ID: 1, ClerkUserID: "user_alice", Username: "alice.old", Active: true},
		&domain.User{ID: 2, Username: "alice", Active: true},
		&domain.User{ID: 3, Username: profile.DisambiguatedUsername(), Active: true},
	)

	err := newResolver(users, newDirectory()).SyncProfile(context.Background(), profile)
	assert.True(t, errors.Is(err, domain.ErrUsernameTaken), "expected ErrUsernameTaken, got %v", err)
	assert.True(t, errors.Is(err, domain.ErrAlreadyExists), "a conflict must be recognisable as permanent")
	assert.Equal(t, "alice.old", users.byClerkID("user_alice").Username, "a failed sync leaves the row unchanged")
	assert.Equal(t, 2, users.updates, "only one retry")
}

func TestSyncProfile_EmailCollisionIsAConflictWithoutRetry(t *testing.T) {
	users := newIdentityUsers(
		&domain.User{ID: 1, ClerkUserID: "user_alice", Username: "alice", Active: true},
		&domain.User{ID: 2, Username: "someone", Email: "alice@example.com", Active: true},
	)

	err := newResolver(users, newDirectory()).SyncProfile(context.Background(), aliceProfile())
	assert.True(t, errors.Is(err, domain.ErrEmailTaken), "expected ErrEmailTaken, got %v", err)
	assert.Equal(t, 1, users.updates)
}

func TestSyncProfile_UnknownUserIsProvisioned(t *testing.T) {
	users := newIdentityUsers()

	require.NoError(t, newResolver(users, newDirectory()).SyncProfile(context.Background(), aliceProfile()))
	assert.Equal(t, 1, users.creates)
	assert.Equal(t, "alice", users.byClerkID("user_alice").Username)
}

// failingUpdates makes every UpdateByClerkID fail with err.
type failingUpdates struct {
	*identityUsers
	err error
}

func (f *failingUpdates) UpdateByClerkID(context.Context, string, string, string) error {
	return f.err
}

func TestSyncProfile_OtherErrorsPropagate(t *testing.T) {
	boom := errors.New("db down")
	users := &failingUpdates{identityUsers: newIdentityUsers(), err: boom}

	err := services.NewIdentityResolver(users, newDirectory()).SyncProfile(context.Background(), aliceProfile())
	assert.ErrorIs(t, err, boom)
	assert.False(t, errors.Is(err, domain.ErrAlreadyExists), "a transient failure must not look like a conflict")
}
