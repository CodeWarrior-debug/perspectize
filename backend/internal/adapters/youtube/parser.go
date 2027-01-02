package youtube

import (
	"fmt"
	"net/url"
	"regexp"
	"strconv"
	"strings"
)

// videoIDPattern matches a video ID at the start of a value. Anything after the
// 11 ID characters (a trailing slash, a stray parameter) is ignored.
var videoIDPattern = regexp.MustCompile(`^[a-zA-Z0-9_-]{11}`)

// ExtractVideoID extracts the video ID from various YouTube URL formats.
// Supported: /watch?v=, youtu.be/, /embed/, /v/, /e/, /shorts/, /live/,
// youtube-nocookie.com, music.youtube.com, m.youtube.com. The scheme is
// optional.
func ExtractVideoID(rawURL string) (string, error) {
	if id := videoIDPattern.FindString(videoIDSegment(rawURL)); id != "" {
		return id, nil
	}
	return "", fmt.Errorf("could not extract video ID from URL: %s", rawURL)
}

// videoIDSegment returns the part of a YouTube URL that holds the video ID, or
// "" when the URL doesn't name a video. The host comes from the parsed URL, so a
// YouTube domain elsewhere in the string doesn't count.
func videoIDSegment(rawURL string) string {
	s := strings.TrimSpace(rawURL)
	lower := strings.ToLower(s)
	if !strings.HasPrefix(lower, "http://") && !strings.HasPrefix(lower, "https://") {
		s = "https://" + strings.TrimPrefix(s, "//")
	}
	u, err := url.Parse(s)
	if err != nil {
		return ""
	}

	host := strings.ToLower(u.Hostname())
	isYouTube := isHostWithin(host, "youtube.com")
	first, rest, _ := strings.Cut(strings.TrimPrefix(u.Path, "/"), "/")

	switch {
	case isHostWithin(host, "youtu.be"):
		return first
	case isYouTube && u.Path == "/watch":
		return u.Query().Get("v")
	case isYouTube || isHostWithin(host, "youtube-nocookie.com"):
		switch first {
		case "embed", "v", "e", "shorts", "live":
			return rest
		}
	}
	return ""
}

// isHostWithin reports whether host is parent or one of its subdomains.
func isHostWithin(host, parent string) bool {
	return host == parent || strings.HasSuffix(host, "."+parent)
}

// ParseISO8601Duration converts ISO 8601 duration string to seconds
// Examples: PT1H30M45S -> 5445, PT10M -> 600, PT45S -> 45
func ParseISO8601Duration(duration string) (int, error) {
	if !strings.HasPrefix(duration, "PT") {
		return 0, fmt.Errorf("invalid duration format: %s", duration)
	}

	duration = strings.TrimPrefix(duration, "PT")

	var hours, minutes, seconds int
	var err error

	// Parse hours
	if idx := strings.Index(duration, "H"); idx != -1 {
		hours, err = strconv.Atoi(duration[:idx])
		if err != nil {
			return 0, fmt.Errorf("invalid hours in duration: %w", err)
		}
		duration = duration[idx+1:]
	}

	// Parse minutes
	if idx := strings.Index(duration, "M"); idx != -1 {
		minutes, err = strconv.Atoi(duration[:idx])
		if err != nil {
			return 0, fmt.Errorf("invalid minutes in duration: %w", err)
		}
		duration = duration[idx+1:]
	}

	// Parse seconds
	if idx := strings.Index(duration, "S"); idx != -1 {
		seconds, err = strconv.Atoi(duration[:idx])
		if err != nil {
			return 0, fmt.Errorf("invalid seconds in duration: %w", err)
		}
	}

	return hours*3600 + minutes*60 + seconds, nil
}
