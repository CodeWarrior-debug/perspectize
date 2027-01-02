package config

import (
	"errors"
	"fmt"
	"net/url"
	"strings"
)

// ValidateDatabaseURL validates the format of a DATABASE_URL connection string
func ValidateDatabaseURL(raw string) error {
	if raw == "" {
		return nil // Empty is valid (not using DATABASE_URL)
	}

	parsed, err := url.Parse(raw)
	if err != nil {
		// url.Parse quotes its input, which holds the password, so its error is
		// not passed on.
		return errors.New("invalid URL format: check that special characters in the password are percent-encoded")
	}

	// Check scheme
	if parsed.Scheme != "postgres" && parsed.Scheme != "postgresql" {
		return fmt.Errorf("invalid scheme %q, must be postgres:// or postgresql://", parsed.Scheme)
	}

	// Check hostname present
	if parsed.Host == "" {
		return fmt.Errorf("missing hostname")
	}

	// Check database name present (path without leading slash)
	dbName := strings.TrimPrefix(parsed.Path, "/")
	if dbName == "" {
		return fmt.Errorf("missing database name in path")
	}

	return nil
}
