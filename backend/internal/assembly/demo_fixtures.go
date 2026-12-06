package assembly

import (
	"context"
	"encoding/json"
	"fmt"
	"strconv"
	"time"

	"github.com/CodeWarrior-debug/perspectize/backend/internal/adapters/tmdb"
	"github.com/CodeWarrior-debug/perspectize/backend/internal/adapters/youtube"
	"github.com/CodeWarrior-debug/perspectize/backend/internal/core/domain"
	"github.com/CodeWarrior-debug/perspectize/backend/internal/core/ports/services"
	"github.com/CodeWarrior-debug/perspectize/backend/internal/demo"
)

// DemoMovieClient is the offline movie client for demo mode. Films staged in the
// demo import sheet resolve to their real title, overview, runtime and
// genres; any other id falls back to the TMDB fixture's canned movie.
type DemoMovieClient struct {
	tmdb.FixtureClient
}

var _ services.MovieClient = DemoMovieClient{}

// NewDemoMovieClient builds the demo-mode movie client.
func NewDemoMovieClient() DemoMovieClient { return DemoMovieClient{} }

// GetMovie shapes a staged film through the same tmdb.ShapeMovie path as a live
// TMDB response, so stored content looks the same.
func (c DemoMovieClient) GetMovie(ctx context.Context, tmdbID int) (*services.MovieMetadata, error) {
	film, ok := demo.ImportFilmByID(strconv.Itoa(tmdbID))
	if !ok {
		return c.FixtureClient.GetMovie(ctx, tmdbID)
	}
	raw := map[string]any{"id": tmdbID, "title": film.Title, "overview": film.Description}
	if film.PublishedAt != nil && len(*film.PublishedAt) >= 10 {
		raw["release_date"] = (*film.PublishedAt)[:10]
	}
	if film.DurationSeconds != nil {
		raw["runtime"] = *film.DurationSeconds / 60
	}
	genres := make([]map[string]string, len(film.Genres))
	for i, g := range film.Genres {
		genres[i] = map[string]string{"name": g}
	}
	raw["genres"] = genres
	crew := []map[string]any{}
	for _, p := range film.People {
		if p.Role == "Director" {
			crew = append(crew, map[string]any{"name": p.Name, "job": "Director"})
		}
	}
	raw["credits"] = map[string]any{"cast": []any{}, "crew": crew}
	body, err := json.Marshal(raw)
	if err != nil {
		return nil, fmt.Errorf("encode demo movie: %w", err)
	}
	meta, err := tmdb.ShapeMovie(body)
	if err != nil {
		return nil, err
	}
	meta.TMDBID = tmdbID
	return meta, nil
}

// FixtureYouTubeClient is an offline services.YouTubeClient for demo mode. Known
// demo video IDs return their canned metadata; any other well-formed ID gets a
// synthetic placeholder, so the "add a video" flow works for any URL without a
// YOUTUBE_API_KEY or network access. URL parsing is the real client's.
type FixtureYouTubeClient struct {
	parser *youtube.Client
}

var _ services.YouTubeClient = (*FixtureYouTubeClient)(nil)

// NewFixtureYouTubeClient builds the offline demo client.
func NewFixtureYouTubeClient() *FixtureYouTubeClient {
	return &FixtureYouTubeClient{parser: youtube.NewClient("")}
}

// ExtractVideoID delegates to the real client's URL parsing.
func (c *FixtureYouTubeClient) ExtractVideoID(url string) (string, error) {
	return c.parser.ExtractVideoID(url)
}

// GetVideoMetadata returns fixture metadata shaped exactly like the trimmed
// response the live client stores, so the frontend can't tell the difference.
func (c *FixtureYouTubeClient) GetVideoMetadata(_ context.Context, videoID string) (*services.VideoMetadata, error) {
	v, ok := demo.VideoByID(videoID)
	if !ok {
		// A row from the seeded import sheet: serve its real metadata.
		v, ok = demo.ImportVideoByID(videoID)
	}
	if !ok {
		v = demo.Video{
			ID:           videoID,
			Title:        fmt.Sprintf("Demo video %s", videoID),
			Description:  "Placeholder metadata served by demo mode's offline YouTube fixtures.",
			ChannelTitle: "Perspectize Demo",
			PublishedAt:  "2024-01-01T00:00:00Z",
			DurationISO:  "PT5M",
			Seconds:      300,
			Views:        "0",
			Likes:        "0",
			Comments:     "0",
		}
	}
	return FixtureMetadata(v)
}

// FixtureMetadata converts a demo video into stored-response metadata. Shared
// with cmd/seed-demo so seeded rows match rows added through the UI.
func FixtureMetadata(v demo.Video) (*services.VideoMetadata, error) {
	var item youtube.YouTubeAPIItem
	item.Snippet.Title = v.Title
	item.Snippet.Description = v.Description
	item.Snippet.ChannelTitle = v.ChannelTitle
	item.Snippet.PublishedAt = v.PublishedAt
	item.Snippet.Tags = v.Tags
	item.ContentDetails.Duration = v.DurationISO
	item.Statistics.ViewCount = v.Views
	item.Statistics.LikeCount = v.Likes
	item.Statistics.CommentCount = v.Comments

	raw, err := json.Marshal(youtube.YouTubeAPIResponse{Items: []youtube.YouTubeAPIItem{item}})
	if err != nil {
		return nil, fmt.Errorf("marshal fixture response: %w", err)
	}
	return &services.VideoMetadata{
		Title:       v.Title,
		Description: v.Description,
		Duration:    v.Seconds,
		ChannelName: v.ChannelTitle,
		Response:    domain.StampSourceDataFetchedAt(raw, time.Now()),
	}, nil
}
