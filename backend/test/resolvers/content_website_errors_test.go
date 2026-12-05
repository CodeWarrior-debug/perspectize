package resolvers_test

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/CodeWarrior-debug/perspectize/backend/internal/core/domain"
)

const createWebsiteMutation = `mutation { createContentFromWebsite(input: { url: "https://example.com/" }) { alreadyExisted content { id } } }`

// A website already on file is a success with alreadyExisted, and the stored row is returned.
func TestCreateContentFromWebsite_ExistingWebsiteReportsAlreadyExisted(t *testing.T) {
	existing := websiteRow(9, "https://example.com/")
	repo := &mockContentRepository{getByURLFn: func(ctx context.Context, url string) (*domain.Content, error) {
		return existing, nil
	}}
	server := setupWebPageServer(repo, stubWebPageClient{meta: webPageMeta("Example", domain.FetchStatusOK, nil)})
	defer server.Close()

	result := executeGraphQL(t, server, createWebsiteMutation)
	require.Empty(t, result.Errors)
	var data struct {
		CreateContentFromWebsite struct {
			AlreadyExisted bool `json:"alreadyExisted"`
			Content        struct {
				ID string `json:"id"`
			} `json:"content"`
		} `json:"createContentFromWebsite"`
	}
	require.NoError(t, json.Unmarshal(result.Data, &data))
	assert.True(t, data.CreateContentFromWebsite.AlreadyExisted)
	assert.Equal(t, "9", data.CreateContentFromWebsite.Content.ID)
}

// A page the fetcher refuses for its input (for example a blocked address) shows
// the webpage input message, not the generic failure.
func TestCreateContentFromWebsite_InputErrorShowsItsMessage(t *testing.T) {
	repo := &mockContentRepository{}
	client := stubWebPageClient{err: fmt.Errorf("%w: address is not public", domain.ErrInvalidInput)}
	server := setupWebPageServer(repo, client)
	defer server.Close()

	result := executeGraphQL(t, server, createWebsiteMutation)
	require.NotEmpty(t, result.Errors)
	assert.Equal(t, "invalid webpage URL: use an http or https link to a public page", result.Errors[0].Message)
}

// An unexpected failure is reported generically, with no internal detail.
func TestCreateContentFromWebsite_UnexpectedErrorIsGeneric(t *testing.T) {
	repo := &mockContentRepository{}
	client := stubWebPageClient{err: errors.New("connection reset by 10.0.0.5")}
	server := setupWebPageServer(repo, client)
	defer server.Close()

	result := executeGraphQL(t, server, createWebsiteMutation)
	require.NotEmpty(t, result.Errors)
	assert.Equal(t, "failed to save website", result.Errors[0].Message)
}
