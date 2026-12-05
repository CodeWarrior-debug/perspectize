package domain

import (
	"crypto/sha256"
	"encoding/hex"
)

// maxUsernameRunes matches users.username (varchar(24)) and the admin-create
// validation in UserService.
const maxUsernameRunes = 24

const neutralUsernameTailRunes = 6

// usernameDigestBytes gives the retry name a 12-character hex suffix.
const usernameDigestBytes = 6

// ClerkEmail is one email address on a Clerk user. Verified is true only when
// Clerk reports the address as verified; a missing or any other status is false.
type ClerkEmail struct {
	ID       string
	Address  string
	Verified bool
}

// ClerkProfile is the identity provider's view of a user, mapped from either
// the Clerk API or a user.* webhook payload. Adapters build it; the rules for
// deriving local profile fields live here, once.
type ClerkProfile struct {
	ClerkID        string
	Username       string
	PrimaryEmailID string
	Emails         []ClerkEmail
}

// primaryEmail returns the entry whose ID is PrimaryEmailID, falling back to the
// first entry. ok is false when the user has no addresses.
func (p ClerkProfile) primaryEmail() (ClerkEmail, bool) {
	for _, e := range p.Emails {
		if e.ID == p.PrimaryEmailID {
			return e, true
		}
	}
	if len(p.Emails) > 0 {
		return p.Emails[0], true
	}
	return ClerkEmail{}, false
}

// PrimaryEmail returns the address whose ID is PrimaryEmailID, falling back to
// the first address, or "" when the user has none.
func (p ClerkProfile) PrimaryEmail() string {
	e, _ := p.primaryEmail()
	return e.Address
}

// PrimaryEmailVerified reports whether the address PrimaryEmail returns is
// verified in Clerk. It is false when the user has no addresses.
func (p ClerkProfile) PrimaryEmailVerified() bool {
	e, _ := p.primaryEmail()
	return e.Verified
}

// neutralUsernamePrefix starts the name given to a user who has no Clerk
// username yet.
const neutralUsernamePrefix = "user-"

// LocalUsername returns the Clerk username truncated to the username column's
// length, else a neutral name ("user-" plus the tail of the Clerk ID).
// Usernames are public, so no part of the email address is ever used.
func (p ClerkProfile) LocalUsername() string {
	if p.Username == "" {
		return neutralUsernamePrefix + lastRunes(p.ClerkID, neutralUsernameTailRunes)
	}
	return firstRunes(p.Username, maxUsernameRunes)
}

// DisambiguatedUsername is the retry name after LocalUsername collides with an
// existing user. The suffix hashes the full Clerk ID so users with the same
// ID tail can retry with different names.
func (p ClerkProfile) DisambiguatedUsername() string {
	digest := sha256.Sum256([]byte(p.ClerkID))
	suffix := hex.EncodeToString(digest[:usernameDigestBytes])
	base := firstRunes(p.LocalUsername(), maxUsernameRunes-1-len(suffix))
	return base + "-" + suffix
}

func firstRunes(s string, n int) string {
	r := []rune(s)
	if len(r) <= n {
		return s
	}
	return string(r[:n])
}

func lastRunes(s string, n int) string {
	r := []rune(s)
	if len(r) <= n {
		return s
	}
	return string(r[len(r)-n:])
}
