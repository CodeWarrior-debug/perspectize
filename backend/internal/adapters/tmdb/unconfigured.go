package tmdb

import (
	"context"

	"github.com/CodeWarrior-debug/perspectize/backend/internal/core/domain"
	"github.com/CodeWarrior-debug/perspectize/backend/internal/core/ports/services"
)

var ErrNotConfigured = domain.ErrMovieLookupNotConfigured

// UnconfiguredClient satisfies services.MovieClient when TMDB_API_READ_ACCESS_TOKEN
// is blank, so the server still starts and movie lookups fail with a clear error.
type UnconfiguredClient struct{}

// GetMovie always fails with ErrNotConfigured.
func (UnconfiguredClient) GetMovie(context.Context, int) (*services.MovieMetadata, error) {
	return nil, ErrNotConfigured
}

// FindMovieByIMDbID always fails with ErrNotConfigured.
func (UnconfiguredClient) FindMovieByIMDbID(context.Context, string) (int, error) {
	return 0, ErrNotConfigured
}

// SearchMovies always fails with ErrNotConfigured.
func (UnconfiguredClient) SearchMovies(context.Context, string, int) (*services.MovieSearchPage, error) {
	return nil, ErrNotConfigured
}

// TrendingMovies always fails with ErrNotConfigured.
func (UnconfiguredClient) TrendingMovies(context.Context, domain.TrendingWindow, int) (*services.MovieSearchPage, error) {
	return nil, ErrNotConfigured
}
