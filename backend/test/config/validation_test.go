package config_test

import (
	"testing"

	"github.com/CodeWarrior-debug/perspectize/backend/internal/config"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// The error is logged at startup, and a URL that fails to parse still holds the
// password, so the error must not repeat any part of it.
func TestValidateDatabaseURL_ParseErrorDoesNotEchoInput(t *testing.T) {
	tests := []struct {
		name string
		url  string
	}{
		{"bad escape in password", "postgres://u:FAKEsecret%zz@127.0.0.1:1/db"},
		{"unencoded slash in password", "postgres://u:FAKEsecret/x@127.0.0.1:1/db"},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			err := config.ValidateDatabaseURL(tt.url)
			require.Error(t, err)
			assert.Contains(t, err.Error(), "invalid URL format")
			assert.NotContains(t, err.Error(), "FAKEsecret")
			assert.NotContains(t, err.Error(), "%zz")
		})
	}
}
