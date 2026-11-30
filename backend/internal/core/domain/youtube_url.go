package domain

// NormalizeYouTubeURL returns the canonical watch URL for a YouTube video ID.
// This is the canonical form stored in the database for deduplication.
// Example: "dQw4w9WgXcQ" -> "https://www.youtube.com/watch?v=dQw4w9WgXcQ"
func NormalizeYouTubeURL(videoID string) string {
	return "https://www.youtube.com/watch?v=" + videoID
}
