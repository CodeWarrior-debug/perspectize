package assembly_test

import (
	"context"
	"encoding/json"
	"testing"

	"github.com/CodeWarrior-debug/perspectize/backend/internal/adapters/youtube"
	"github.com/CodeWarrior-debug/perspectize/backend/internal/assembly"
	"github.com/CodeWarrior-debug/perspectize/backend/internal/core/domain"
	"github.com/CodeWarrior-debug/perspectize/backend/internal/demo"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestDemoMovieURLMatchesCanonical(t *testing.T) {
	assert.Equal(t, domain.CanonicalMovieURL(27205), demo.MovieURL("27205"))
}

func TestDemoMovieClient_GetMovie(t *testing.T) {
	c := assembly.NewDemoMovieClient()
	meta, err := c.GetMovie(context.Background(), 27205)
	require.NoError(t, err)
	assert.Equal(t, 27205, meta.TMDBID)
	assert.Equal(t, "Inception", meta.Title)
	require.NotNil(t, meta.RuntimeSeconds)
	assert.Equal(t, 148*60, *meta.RuntimeSeconds)
	var shaped map[string]any
	require.NoError(t, json.Unmarshal(meta.Response, &shaped))

	other, err := c.GetMovie(context.Background(), 603)
	require.NoError(t, err)
	assert.Equal(t, 603, other.TMDBID, "unknown ids fall back to the canned fixture")
}

func TestFixtureYouTubeClient_KnownVideo(t *testing.T) {
	c := assembly.NewFixtureYouTubeClient()
	id, err := c.ExtractVideoID("https://youtu.be/aircAruvnKk")
	require.NoError(t, err)

	meta, err := c.GetVideoMetadata(context.Background(), id)
	require.NoError(t, err)
	assert.Equal(t, "3Blue1Brown", meta.ChannelName)
	assert.Equal(t, 1120, meta.Duration)

	// Stored response must decode like a live, trimmed API response.
	var resp youtube.YouTubeAPIResponse
	require.NoError(t, json.Unmarshal(meta.Response, &resp))
	require.Len(t, resp.Items, 1)
	assert.Equal(t, meta.Title, resp.Items[0].Snippet.Title)
	assert.Equal(t, "PT18M40S", resp.Items[0].ContentDetails.Duration)
	d, err := youtube.ParseISO8601Duration(resp.Items[0].ContentDetails.Duration)
	require.NoError(t, err)
	assert.Equal(t, meta.Duration, d)
}

func TestFixtureYouTubeClient_UnknownVideoGetsPlaceholder(t *testing.T) {
	meta, err := assembly.NewFixtureYouTubeClient().GetVideoMetadata(context.Background(), "abcdefghijk")
	require.NoError(t, err)
	assert.Contains(t, meta.Title, "abcdefghijk")
	assert.Equal(t, 300, meta.Duration)
}
