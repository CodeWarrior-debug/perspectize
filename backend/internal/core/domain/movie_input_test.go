package domain

import "testing"

func TestParseMovieInput(t *testing.T) {
	tests := []struct {
		name     string
		in       string
		wantTMDB int
		wantIMDb string
		wantErr  bool
	}{
		{"slug url", "https://www.themoviedb.org/movie/603-the-matrix", 603, "", false},
		{"bare url", "https://www.themoviedb.org/movie/603", 603, "", false},
		{"no scheme", "themoviedb.org/movie/603", 603, "", false},
		{"imdb url", "https://www.imdb.com/title/tt0133093/", 0, "tt0133093", false},
		{"imdb url no scheme", "imdb.com/title/tt0133093", 0, "tt0133093", false},
		{"tt id alone", "tt0133093", 0, "tt0133093", false},
		{"tv url", "https://www.themoviedb.org/tv/1396-breaking-bad", 0, "", true},
		{"garbage", "not a movie", 0, "", true},
		{"empty", "", 0, "", true},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			id, imdb, err := ParseMovieInput(tt.in)
			if (err != nil) != tt.wantErr {
				t.Fatalf("err = %v, wantErr %v", err, tt.wantErr)
			}
			if id != tt.wantTMDB || imdb != tt.wantIMDb {
				t.Errorf("got (%d, %q), want (%d, %q)", id, imdb, tt.wantTMDB, tt.wantIMDb)
			}
		})
	}
}

func TestParseMovieInput_RejectsShortIMDbID(t *testing.T) {
	if _, _, err := ParseMovieInput("tt123"); err == nil {
		t.Error("expected error for 3-digit id")
	}
	if _, _, err := ParseMovieInput("https://www.imdb.com/title/tt123/"); err == nil {
		t.Error("expected error for 3-digit id in URL")
	}
}

func TestCanonicalMovieURL(t *testing.T) {
	if got := CanonicalMovieURL(603); got != "https://www.themoviedb.org/movie/603" {
		t.Errorf("got %q", got)
	}
}
