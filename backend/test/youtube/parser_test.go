package youtube_test

import (
	"testing"

	"github.com/CodeWarrior-debug/perspectize/backend/internal/adapters/youtube"
	"github.com/CodeWarrior-debug/perspectize/backend/internal/core/domain"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// --- ExtractVideoID Tests ---

func TestExtractVideoID_StandardURL(t *testing.T) {
	id, err := youtube.ExtractVideoID("https://www.youtube.com/watch?v=dQw4w9WgXcQ")
	require.NoError(t, err)
	assert.Equal(t, "dQw4w9WgXcQ", id)
}

func TestExtractVideoID_ShortURL(t *testing.T) {
	id, err := youtube.ExtractVideoID("https://youtu.be/dQw4w9WgXcQ")
	require.NoError(t, err)
	assert.Equal(t, "dQw4w9WgXcQ", id)
}

func TestExtractVideoID_EmbedURL(t *testing.T) {
	id, err := youtube.ExtractVideoID("https://www.youtube.com/embed/dQw4w9WgXcQ")
	require.NoError(t, err)
	assert.Equal(t, "dQw4w9WgXcQ", id)
}

func TestExtractVideoID_OldStyleURL(t *testing.T) {
	id, err := youtube.ExtractVideoID("https://www.youtube.com/v/dQw4w9WgXcQ")
	require.NoError(t, err)
	assert.Equal(t, "dQw4w9WgXcQ", id)
}

func TestExtractVideoID_WithExtraParams(t *testing.T) {
	id, err := youtube.ExtractVideoID("https://www.youtube.com/watch?v=dQw4w9WgXcQ&list=PLrAXtmErZgOeiKm4sgNOknGvNjby9efdf")
	require.NoError(t, err)
	assert.Equal(t, "dQw4w9WgXcQ", id)
}

func TestExtractVideoID_WithHyphenAndUnderscore(t *testing.T) {
	id, err := youtube.ExtractVideoID("https://www.youtube.com/watch?v=a1B-c2D_e3F")
	require.NoError(t, err)
	assert.Equal(t, "a1B-c2D_e3F", id)
}

func TestExtractVideoID_InvalidURL(t *testing.T) {
	_, err := youtube.ExtractVideoID("https://www.example.com/video")
	require.Error(t, err)
	assert.Contains(t, err.Error(), "could not extract video ID")
}

func TestExtractVideoID_EmptyString(t *testing.T) {
	_, err := youtube.ExtractVideoID("")
	require.Error(t, err)
	assert.Contains(t, err.Error(), "could not extract video ID")
}

func TestExtractVideoID_RandomText(t *testing.T) {
	_, err := youtube.ExtractVideoID("not a url at all")
	require.Error(t, err)
}

func TestExtractVideoID_HTTPWithoutS(t *testing.T) {
	id, err := youtube.ExtractVideoID("http://www.youtube.com/watch?v=dQw4w9WgXcQ")
	require.NoError(t, err)
	assert.Equal(t, "dQw4w9WgXcQ", id)
}

func TestExtractVideoID_ShortsURL(t *testing.T) {
	id, err := youtube.ExtractVideoID("https://www.youtube.com/shorts/dQw4w9WgXcQ")
	require.NoError(t, err)
	assert.Equal(t, "dQw4w9WgXcQ", id)
}

func TestExtractVideoID_LiveURL(t *testing.T) {
	id, err := youtube.ExtractVideoID("https://www.youtube.com/live/dQw4w9WgXcQ")
	require.NoError(t, err)
	assert.Equal(t, "dQw4w9WgXcQ", id)
}

func TestExtractVideoID_ShortEmbedURL(t *testing.T) {
	id, err := youtube.ExtractVideoID("https://www.youtube.com/e/dQw4w9WgXcQ")
	require.NoError(t, err)
	assert.Equal(t, "dQw4w9WgXcQ", id)
}

func TestExtractVideoID_NoCookieEmbedURL(t *testing.T) {
	id, err := youtube.ExtractVideoID("https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ")
	require.NoError(t, err)
	assert.Equal(t, "dQw4w9WgXcQ", id)
}

func TestExtractVideoID_MusicYouTubeURL(t *testing.T) {
	id, err := youtube.ExtractVideoID("https://music.youtube.com/watch?v=dQw4w9WgXcQ")
	require.NoError(t, err)
	assert.Equal(t, "dQw4w9WgXcQ", id)
}

func TestExtractVideoID_MobileURL(t *testing.T) {
	id, err := youtube.ExtractVideoID("https://m.youtube.com/watch?v=dQw4w9WgXcQ")
	require.NoError(t, err)
	assert.Equal(t, "dQw4w9WgXcQ", id)
}

func TestExtractVideoID_ShortsWithParams(t *testing.T) {
	id, err := youtube.ExtractVideoID("https://youtube.com/shorts/dQw4w9WgXcQ?si=abc123")
	require.NoError(t, err)
	assert.Equal(t, "dQw4w9WgXcQ", id)
}

func TestExtractVideoID_LiveWithParams(t *testing.T) {
	id, err := youtube.ExtractVideoID("https://youtube.com/live/dQw4w9WgXcQ?feature=share")
	require.NoError(t, err)
	assert.Equal(t, "dQw4w9WgXcQ", id)
}

func TestExtractVideoID_AcceptedForms(t *testing.T) {
	tests := []struct {
		name string
		url  string
	}{
		{"no scheme", "youtube.com/watch?v=dQw4w9WgXcQ"},
		{"no scheme with www", "www.youtube.com/watch?v=dQw4w9WgXcQ"},
		{"no scheme short URL", "youtu.be/dQw4w9WgXcQ"},
		{"protocol relative", "//youtu.be/dQw4w9WgXcQ"},
		{"surrounding whitespace", "  https://youtu.be/dQw4w9WgXcQ\n"},
		{"trailing slash after ID", "https://www.youtube.com/watch?v=dQw4w9WgXcQ/"},
		{"short URL with params", "https://youtu.be/dQw4w9WgXcQ?si=abc123"},
		{"v is not the first param", "https://www.youtube.com/watch?app=desktop&v=dQw4w9WgXcQ"},
		{"mixed case scheme and host", "HTTPS://WWW.YouTube.com/watch?v=dQw4w9WgXcQ"},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			id, err := youtube.ExtractVideoID(tt.url)
			require.NoError(t, err)
			assert.Equal(t, "dQw4w9WgXcQ", id)
		})
	}
}

func TestExtractVideoID_RejectedForms(t *testing.T) {
	tests := []struct {
		name string
		url  string
	}{
		{"youtube in the path of another host", "https://example.com/youtube.com/watch?v=dQw4w9WgXcQ"},
		{"youtube link in a query param", "https://example.com/?u=https://youtu.be/dQw4w9WgXcQ"},
		{"youtube as a subdomain prefix", "https://youtube.com.example.com/watch?v=dQw4w9WgXcQ"},
		{"look-alike youtube.com", "https://notyoutube.com/watch?v=dQw4w9WgXcQ"},
		{"look-alike youtu.be", "https://notyoutu.be/dQw4w9WgXcQ"},
		{"look-alike nocookie", "https://notyoutube-nocookie.com/embed/dQw4w9WgXcQ"},
		{"youtube as userinfo", "https://youtube.com@example.com/watch?v=dQw4w9WgXcQ"},
		{"backslash in host", `https://example.com\.youtube.com/watch?v=dQw4w9WgXcQ`},
		{"script scheme", "javascript:alert(1)//youtube.com/watch?v=dQw4w9WgXcQ"},
		{"text before the URL", "see https://youtu.be/dQw4w9WgXcQ"},
		{"watch on nocookie", "https://www.youtube-nocookie.com/watch?v=dQw4w9WgXcQ"},
		{"ID too short", "https://youtu.be/short"},
		{"watch without v", "https://www.youtube.com/watch?list=dQw4w9WgXcQ"},
		{"channel page", "https://www.youtube.com/channel/dQw4w9WgXcQ"},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			id, err := youtube.ExtractVideoID(tt.url)
			require.Error(t, err)
			assert.Contains(t, err.Error(), "could not extract video ID")
			assert.Empty(t, id)
		})
	}
}

// --- NormalizeYouTubeURL Tests ---

func TestNormalizeYouTubeURL(t *testing.T) {
	tests := []struct {
		name     string
		videoID  string
		expected string
	}{
		{"standard 11-char ID", "dQw4w9WgXcQ", "https://www.youtube.com/watch?v=dQw4w9WgXcQ"},
		{"ID with hyphens and underscores", "a1B-c2D_e3F", "https://www.youtube.com/watch?v=a1B-c2D_e3F"},
		{"short ID", "abc", "https://www.youtube.com/watch?v=abc"},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			result := domain.NormalizeYouTubeURL(tt.videoID)
			assert.Equal(t, tt.expected, result)
		})
	}
}

// --- ParseISO8601Duration Tests ---

func TestParseISO8601Duration_HoursMinutesSeconds(t *testing.T) {
	seconds, err := youtube.ParseISO8601Duration("PT1H30M45S")
	require.NoError(t, err)
	assert.Equal(t, 5445, seconds) // 1*3600 + 30*60 + 45
}

func TestParseISO8601Duration_MinutesOnly(t *testing.T) {
	seconds, err := youtube.ParseISO8601Duration("PT10M")
	require.NoError(t, err)
	assert.Equal(t, 600, seconds)
}

func TestParseISO8601Duration_SecondsOnly(t *testing.T) {
	seconds, err := youtube.ParseISO8601Duration("PT45S")
	require.NoError(t, err)
	assert.Equal(t, 45, seconds)
}

func TestParseISO8601Duration_HoursOnly(t *testing.T) {
	seconds, err := youtube.ParseISO8601Duration("PT2H")
	require.NoError(t, err)
	assert.Equal(t, 7200, seconds)
}

func TestParseISO8601Duration_HoursAndMinutes(t *testing.T) {
	seconds, err := youtube.ParseISO8601Duration("PT1H15M")
	require.NoError(t, err)
	assert.Equal(t, 4500, seconds) // 1*3600 + 15*60
}

func TestParseISO8601Duration_MinutesAndSeconds(t *testing.T) {
	seconds, err := youtube.ParseISO8601Duration("PT5M30S")
	require.NoError(t, err)
	assert.Equal(t, 330, seconds) // 5*60 + 30
}

func TestParseISO8601Duration_HoursAndSeconds(t *testing.T) {
	seconds, err := youtube.ParseISO8601Duration("PT1H10S")
	require.NoError(t, err)
	assert.Equal(t, 3610, seconds) // 1*3600 + 10
}

func TestParseISO8601Duration_ZeroDuration(t *testing.T) {
	seconds, err := youtube.ParseISO8601Duration("PT0S")
	require.NoError(t, err)
	assert.Equal(t, 0, seconds)
}

func TestParseISO8601Duration_InvalidPrefix(t *testing.T) {
	_, err := youtube.ParseISO8601Duration("P1H30M")
	require.Error(t, err)
	assert.Contains(t, err.Error(), "invalid duration format")
}

func TestParseISO8601Duration_EmptyString(t *testing.T) {
	_, err := youtube.ParseISO8601Duration("")
	require.Error(t, err)
	assert.Contains(t, err.Error(), "invalid duration format")
}

func TestParseISO8601Duration_NoComponents(t *testing.T) {
	// PT with nothing after it - returns 0
	seconds, err := youtube.ParseISO8601Duration("PT")
	require.NoError(t, err)
	assert.Equal(t, 0, seconds)
}

func TestParseISO8601Duration_LargeValues(t *testing.T) {
	seconds, err := youtube.ParseISO8601Duration("PT10H59M59S")
	require.NoError(t, err)
	assert.Equal(t, 39599, seconds) // 10*3600 + 59*60 + 59
}
