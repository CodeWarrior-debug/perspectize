package resolvers

import (
	"encoding/json"
	"testing"

	"github.com/CodeWarrior-debug/perspectize/backend/internal/core/domain"
	"github.com/stretchr/testify/assert"
)

func TestDomainToModel_ChannelID(t *testing.T) {
	tests := []struct {
		name        string
		contentType domain.ContentType
		response    string
		want        *string
	}{
		{
			name:        "YouTube row exposes the stored channel id",
			contentType: domain.ContentTypeYouTubeVideo,
			response:    `{"items":[{"snippet":{"channelId":"UCabc","channelTitle":"Chan"}}]}`,
			want:        strPtr("UCabc"),
		},
		{
			name:        "YouTube row stored before the field existed is nil",
			contentType: domain.ContentTypeYouTubeVideo,
			response:    `{"items":[{"snippet":{"channelTitle":"Chan"}}]}`,
		},
		{
			name:        "YouTube row with an empty channel id is nil",
			contentType: domain.ContentTypeYouTubeVideo,
			response:    `{"items":[{"snippet":{"channelId":""}}]}`,
		},
		{
			name:        "non-YouTube row is nil even when the payload carries the key",
			contentType: domain.ContentTypeMovie,
			response:    `{"items":[{"snippet":{"channelId":"UCabc"}}]}`,
		},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			m := domainToModel(&domain.Content{ID: 1, ContentType: tt.contentType, Response: json.RawMessage(tt.response)})
			assert.Equal(t, tt.want, m.ChannelID)
		})
	}
}
