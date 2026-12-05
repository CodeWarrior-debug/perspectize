package tmdb

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"

	"go.opentelemetry.io/contrib/instrumentation/net/http/otelhttp"

	"github.com/CodeWarrior-debug/perspectize/backend/internal/core/domain"
	"github.com/CodeWarrior-debug/perspectize/backend/internal/core/ports/services"
)

// ErrTMDBAPI is returned for any non-404 upstream failure. It never carries the
// token or the upstream body.
var ErrTMDBAPI = errors.New("tmdb API error")

// maxResponseBytes caps how much of an upstream body is read.
const maxResponseBytes = 5 << 20

// Client implements services.MovieClient against the TMDB v3 API.
type Client struct {
	token      string
	httpClient *http.Client
	baseURL    string
}

var (
	_ services.MovieClient         = (*Client)(nil)
	_ services.MovieSearchClient   = (*Client)(nil)
	_ services.MovieTrendingClient = (*Client)(nil)
)

// NewClient creates a TMDB client authenticated with a v4 read-access bearer token.
func NewClient(token string) *Client {
	return &Client{
		token:      token,
		httpClient: &http.Client{Timeout: 10 * time.Second, Transport: otelhttp.NewTransport(http.DefaultTransport)},
		baseURL:    "https://api.themoviedb.org/3",
	}
}

// get performs an authenticated GET and returns the body on 200.
// Errors are sanitized: no token, no URL, no upstream body.
func (c *Client) get(ctx context.Context, path string, query url.Values) ([]byte, error) {
	endpoint := c.baseURL + path
	if len(query) > 0 {
		endpoint += "?" + query.Encode()
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, endpoint, nil)
	if err != nil {
		return nil, fmt.Errorf("%w: failed to create request", ErrTMDBAPI)
	}
	req.Header.Set("Authorization", "Bearer "+c.token)
	req.Header.Set("Accept", "application/json")

	resp, err := c.httpClient.Do(req)
	if err != nil {
		if ctxErr := ctx.Err(); ctxErr != nil {
			// Preserve cancellation/deadline for callers; never include err (embeds the URL).
			return nil, fmt.Errorf("%w: request aborted: %w", ErrTMDBAPI, ctxErr)
		}
		// *url.Error embeds the full URL; log/return only the cause class, never err itself.
		slog.Error("TMDB request failed", "path", path, "timeout", isTimeout(err))
		return nil, fmt.Errorf("%w: request failed", ErrTMDBAPI)
	}
	defer resp.Body.Close()

	if resp.StatusCode == http.StatusNotFound {
		return nil, fmt.Errorf("%w: movie not found", domain.ErrNotFound)
	}
	if resp.StatusCode != http.StatusOK {
		slog.Error("TMDB returned error", "status", resp.StatusCode, "path", path)
		return nil, fmt.Errorf("%w: status %d", ErrTMDBAPI, resp.StatusCode)
	}

	body, err := io.ReadAll(io.LimitReader(resp.Body, maxResponseBytes+1))
	if err != nil {
		if ctxErr := ctx.Err(); ctxErr != nil {
			return nil, fmt.Errorf("%w: request aborted: %w", ErrTMDBAPI, ctxErr)
		}
		return nil, fmt.Errorf("%w: failed to read response body", ErrTMDBAPI)
	}
	if len(body) > maxResponseBytes {
		slog.Error("TMDB response too large", "path", path)
		return nil, fmt.Errorf("%w: response too large", ErrTMDBAPI)
	}
	return body, nil
}

func isTimeout(err error) bool {
	var ne interface{ Timeout() bool }
	return errors.As(err, &ne) && ne.Timeout()
}

// GetMovie fetches a movie with credits, release dates, external ids and keywords, shaped for storage.
func (c *Client) GetMovie(ctx context.Context, tmdbID int) (*services.MovieMetadata, error) {
	q := url.Values{}
	q.Set("append_to_response", "credits,release_dates,external_ids,keywords")
	body, err := c.get(ctx, fmt.Sprintf("/movie/%d", tmdbID), q)
	if err != nil {
		return nil, err
	}
	meta, err := ShapeMovie(body)
	if err != nil {
		return nil, err
	}
	if meta.TMDBID == 0 {
		meta.TMDBID = tmdbID
	}
	return meta, nil
}

// FindMovieByIMDbID resolves an IMDb id to a TMDB movie id.
func (c *Client) FindMovieByIMDbID(ctx context.Context, imdbID string) (int, error) {
	if !domain.IsIMDbTitleID(imdbID) {
		return 0, fmt.Errorf("%w: invalid IMDb id", domain.ErrInvalidMovieInput)
	}
	q := url.Values{}
	q.Set("external_source", "imdb_id")
	body, err := c.get(ctx, "/find/"+imdbID, q)
	if err != nil {
		return 0, err
	}
	var res struct {
		MovieResults []struct {
			ID int `json:"id"`
		} `json:"movie_results"`
	}
	if err := json.Unmarshal(body, &res); err != nil {
		return 0, fmt.Errorf("%w: failed to parse find response", ErrTMDBAPI)
	}
	if len(res.MovieResults) == 0 {
		return 0, fmt.Errorf("%w: no movie for IMDb id %s", domain.ErrNotFound, imdbID)
	}
	return res.MovieResults[0].ID, nil
}

// SearchMovies runs a TMDB title search. Adult titles are excluded. Errors are
// sanitized by get: no token, no URL, no upstream body.
func (c *Client) SearchMovies(ctx context.Context, query string, page int) (*services.MovieSearchPage, error) {
	q := url.Values{}
	q.Set("query", query)
	q.Set("page", strconv.Itoa(page))
	q.Set("include_adult", "false")
	q.Set("language", "en-US")
	body, err := c.get(ctx, "/search/movie", q)
	if err != nil {
		return nil, err
	}
	return ParseMovieSearch(body)
}

// TrendingMovies fetches TMDB's trending movies for a day or week window. The
// window is lowercased into the path (/trending/movie/day|week). Anything other
// than DAY or WEEK is rejected here so it can never shape the URL.
func (c *Client) TrendingMovies(ctx context.Context, window domain.TrendingWindow, page int) (*services.MovieSearchPage, error) {
	if window != domain.TrendingWindowDay && window != domain.TrendingWindowWeek {
		return nil, fmt.Errorf("%w: unknown trending window", domain.ErrInvalidInput)
	}
	q := url.Values{}
	q.Set("page", strconv.Itoa(page))
	q.Set("language", "en-US")
	body, err := c.get(ctx, "/trending/movie/"+strings.ToLower(string(window)), q)
	if err != nil {
		return nil, err
	}
	return ParseMovieSearch(body)
}
