package domain

import (
	"errors"
	"fmt"
	"regexp"
	"strconv"
	"strings"
)

var (
	tmdbMovieRe = regexp.MustCompile(`(?i)themoviedb\.org/movie/(\d+)(?:[-/?#]|$)`)
	imdbURLRe   = regexp.MustCompile(`(?i)imdb\.com/title/(tt\d{5,})(?:[/?#]|$)`)
	imdbIDRe    = regexp.MustCompile(`^tt\d{5,}$`)
)

// ErrInvalidMovieInput is returned when a string is not a recognised TMDB movie or IMDb title reference.
var ErrInvalidMovieInput = errors.New("not a TMDB movie URL or IMDb title")

// ErrMovieLookupNotConfigured is returned when a movie lookup needs the TMDB client and none is configured.
var ErrMovieLookupNotConfigured = errors.New("movie lookup is not configured")

// IsIMDbTitleID reports whether s is a well-formed IMDb title id ("tt" followed by at
// least five digits). It is the one definition of that shape, used by input parsing
// and by the TMDB client.
func IsIMDbTitleID(s string) bool {
	return imdbIDRe.MatchString(s)
}

// ParseMovieInput extracts a TMDB movie id or an IMDb id from a user-supplied
// URL or bare IMDb id. Exactly one of tmdbID / imdbID is set on success.
func ParseMovieInput(raw string) (tmdbID int, imdbID string, err error) {
	s := strings.TrimSpace(raw)
	if m := tmdbMovieRe.FindStringSubmatch(s); m != nil {
		id, convErr := strconv.Atoi(m[1])
		if convErr != nil || id <= 0 {
			return 0, "", ErrInvalidMovieInput
		}
		return id, "", nil
	}
	if m := imdbURLRe.FindStringSubmatch(s); m != nil {
		return 0, strings.ToLower(m[1]), nil
	}
	if IsIMDbTitleID(strings.ToLower(s)) {
		return 0, strings.ToLower(s), nil
	}
	return 0, "", ErrInvalidMovieInput
}

// CanonicalMovieURL is the canonical content URL stored for a TMDB movie.
func CanonicalMovieURL(id int) string {
	return fmt.Sprintf("https://www.themoviedb.org/movie/%d", id)
}
