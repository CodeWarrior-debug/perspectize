package config_test

import (
	"path/filepath"
	"testing"

	"github.com/CodeWarrior-debug/perspectize/backend/internal/config"
	"github.com/CodeWarrior-debug/perspectize/backend/internal/core/domain"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func loadWithEnv(t *testing.T, env map[string]string) *config.Config {
	t.Helper()
	clearConfigEnvVars(t)
	for k, v := range env {
		t.Setenv(k, v)
	}
	cfg, err := config.Load(filepath.Join(t.TempDir(), "missing.json"))
	require.NoError(t, err)
	return cfg
}

// With nothing set the sweep is off, would run at 08:00 UTC (3 AM US Eastern
// in winter), and the window is left unset (0) for the domain to default.
func TestLoad_SourceDataDefaults(t *testing.T) {
	cfg := loadWithEnv(t, nil)
	assert.False(t, cfg.SourceDataSweepEnabled, "deleting data is opt-in")
	assert.Equal(t, 8, cfg.SourceDataSweepHourUTC)
	assert.Equal(t, 0, cfg.SourceDataMaxAgeDays, "config does not import the domain, so unset stays 0")
}

// Config leaves the window unset and the domain turns that into 28 full days,
// which is what the server does at startup (domain.SetSourceDataMaxAgeDays).
func TestLoad_UnsetSourceDataMaxAgeDaysMeansTheDomainDefaultOf28(t *testing.T) {
	orig := domain.SourceDataMaxAgeDays()
	t.Cleanup(func() { domain.SetSourceDataMaxAgeDays(orig) })
	domain.SetSourceDataMaxAgeDays(domain.DefaultSourceDataMaxAgeDays)

	cfg := loadWithEnv(t, nil)
	domain.SetSourceDataMaxAgeDays(cfg.SourceDataMaxAgeDays)

	assert.Equal(t, 28, domain.SourceDataMaxAgeDays())
}

func TestLoad_SourceDataSweepEnabled(t *testing.T) {
	tests := []struct {
		env  string
		want bool
	}{
		{"true", true},
		{"TRUE", true},
		{"1", true},
		{"false", false},
		{"0", false},
		{"yes", false}, // not a ParseBool value: stays off rather than guessing
		{"enabled", false},
		{"", false},
	}
	for _, tt := range tests {
		t.Run("env="+tt.env, func(t *testing.T) {
			cfg := loadWithEnv(t, map[string]string{"SOURCE_DATA_SWEEP_ENABLED": tt.env})
			assert.Equal(t, tt.want, cfg.SourceDataSweepEnabled)
		})
	}
}

func TestLoad_SourceDataSweepHourUTC_Boundaries(t *testing.T) {
	tests := []struct {
		env  string
		want int
	}{
		{"0", 0}, // midnight UTC is a real hour, not "unset"
		{"7", 7},
		{"23", 23},
		{"24", config.DefaultSourceDataSweepHourUTC},
		{"-1", config.DefaultSourceDataSweepHourUTC},
		{"abc", config.DefaultSourceDataSweepHourUTC},
		{"", config.DefaultSourceDataSweepHourUTC},
	}
	for _, tt := range tests {
		t.Run("env="+tt.env, func(t *testing.T) {
			cfg := loadWithEnv(t, map[string]string{"SOURCE_DATA_SWEEP_HOUR_UTC": tt.env})
			assert.Equal(t, tt.want, cfg.SourceDataSweepHourUTC)
		})
	}
}

func TestLoad_SourceDataMaxAgeDays_Boundaries(t *testing.T) {
	tests := []struct {
		env  string
		want int
	}{
		{"1", 1},
		{"14", 14},
		{"3650", 3650},
		{"3651", 0},   // out of range: left unset, the domain default applies
		{"200000", 0}, // would overflow time.Duration
		{"0", 0},
		{"-5", 0},
		{"x", 0},
	}
	for _, tt := range tests {
		t.Run("env="+tt.env, func(t *testing.T) {
			cfg := loadWithEnv(t, map[string]string{"SOURCE_DATA_MAX_AGE_DAYS": tt.env})
			assert.Equal(t, tt.want, cfg.SourceDataMaxAgeDays)
		})
	}
}
