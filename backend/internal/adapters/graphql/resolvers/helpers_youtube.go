package resolvers

import (
	"encoding/json"
	"log/slog"
	"strconv"

	"github.com/CodeWarrior-debug/perspectize/backend/internal/adapters/graphql/model"
	"github.com/CodeWarrior-debug/perspectize/backend/internal/core/domain"
)

// applyYouTubeFields copies the snippet and statistics of a YouTube video's raw
// response onto m. A field the response leaves empty stays nil.
func applyYouTubeFields(m *model.Content, c *domain.Content) {
	// Extract fields from the YouTube API response
	var resp struct {
		Items []struct {
			Snippet struct {
				ChannelID    string   `json:"channelId"`
				ChannelTitle string   `json:"channelTitle"`
				PublishedAt  string   `json:"publishedAt"`
				Tags         []string `json:"tags"`
				Description  string   `json:"description"`
			} `json:"snippet"`
			Statistics struct {
				ViewCount    string `json:"viewCount"`
				LikeCount    string `json:"likeCount"`
				CommentCount string `json:"commentCount"`
			} `json:"statistics"`
		} `json:"items"`
	}
	if err := json.Unmarshal(c.Response, &resp); err != nil {
		slog.Warn("failed to parse YouTube response JSON", "contentID", c.ID, "error", err)
	} else if len(resp.Items) > 0 {
		item := resp.Items[0]

		// Extract snippet fields
		if item.Snippet.ChannelTitle != "" {
			m.ChannelTitle = &item.Snippet.ChannelTitle
		}
		// Only YouTube rows expose a channel ID; a response without one leaves it nil.
		if c.ContentType == domain.ContentTypeYouTubeVideo && item.Snippet.ChannelID != "" {
			m.ChannelID = &item.Snippet.ChannelID
		}
		if item.Snippet.PublishedAt != "" {
			m.PublishedAt = &item.Snippet.PublishedAt
		}
		if len(item.Snippet.Tags) > 0 {
			m.Tags = item.Snippet.Tags
		}
		if item.Snippet.Description != "" {
			m.Description = &item.Snippet.Description
		}

		// Extract statistics — empty strings from YouTube API default to 0
		stats := item.Statistics
		m.ViewCount = parseStatCount(stats.ViewCount, "viewCount", c.ID)
		m.LikeCount = parseStatCount(stats.LikeCount, "likeCount", c.ID)
		m.CommentCount = parseStatCount(stats.CommentCount, "commentCount", c.ID)
	}
}

// parseStatCount parses a YouTube statistics string to *int.
// Returns pointer to 0 for empty strings, nil for non-numeric values.
func parseStatCount(value, field string, contentID int) *int {
	// An empty value is a count the source did not report: nil, never zero.
	if value == "" {
		return nil
	}
	v, err := strconv.Atoi(value)
	if err != nil {
		slog.Warn("failed to parse "+field, "value", value, "contentID", contentID, "error", err)
		return nil
	}
	return &v
}
