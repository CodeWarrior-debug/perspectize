package services_test

import (
	"context"
	"testing"
	"time"

	"github.com/CodeWarrior-debug/perspectize/backend/internal/core/services"
	"github.com/stretchr/testify/assert"
)

func TestBuildInfoService_StartedAtUsesInjectedClock(t *testing.T) {
	want := time.Date(2026, 3, 4, 5, 6, 7, 0, time.UTC)
	svc := services.NewBuildInfoService(&fakeBuildInfoRepo{}, services.WithBuildInfoClock(func() time.Time { return want }))

	info := svc.Get(context.Background())

	assert.True(t, info.StartedAt.Equal(want), "StartedAt = %v, want %v", info.StartedAt, want)
	assert.Equal(t, time.UTC, info.StartedAt.Location())
}
