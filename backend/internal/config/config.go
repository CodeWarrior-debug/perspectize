package config

import (
	"encoding/json"
	"fmt"
	"os"
	"strconv"
)

// Config represents the application configuration
type Config struct {
	Server   ServerConfig   `json:"server"`
	Database DatabaseConfig `json:"database"`
	YouTube  YouTubeConfig  `json:"youtube"`
	Logging  LoggingConfig  `json:"logging"`

	// TMDBReadAccessToken is the TMDB v4 read access token (TMDB_API_READ_ACCESS_TOKEN).
	// Blank disables movie lookups without stopping the server.
	TMDBReadAccessToken string `json:"tmdb_read_access_token,omitempty"`

	// MessageRetentionMax caps how many of the newest messages each thread
	// keeps. 0 (the default) disables the application-side retention sweep
	// entirely — threads grow unbounded. Set via MESSAGE_RETENTION_MAX.
	MessageRetentionMax int `json:"message_retention_max"`

	// MessageRetentionSweepMinutes is how often the retention sweep runs when
	// enabled. Defaults to 15. Set via MESSAGE_RETENTION_SWEEP_MINUTES.
	MessageRetentionSweepMinutes int `json:"message_retention_sweep_minutes"`

	// SourceDataMaxAgeDays is how old fetched source counts (YouTube views,
	// likes, comments) may get before they are hidden and swept. 0 (unset) means
	// the domain default (domain.DefaultSourceDataMaxAgeDays, 28 days). A value
	// from 1 to MaxSourceDataMaxAgeDays is used as given; anything else leaves it
	// unset. Set via SOURCE_DATA_MAX_AGE_DAYS.
	SourceDataMaxAgeDays int `json:"source_data_max_age_days"`

	// SourceDataSweepEnabled turns on the daily sweep that clears counts older
	// than SourceDataMaxAgeDays. Off by default, because the sweep deletes data;
	// the admin runSourceDataSweep mutation works either way. Set via
	// SOURCE_DATA_SWEEP_ENABLED (true/false).
	SourceDataSweepEnabled bool `json:"source_data_sweep_enabled"`

	// SourceDataSweepHourUTC is the UTC hour (0-23) the daily sweep runs at.
	// Default 8, which is 3 AM US Eastern in winter (4 AM in summer; it does
	// not follow daylight saving). Set via SOURCE_DATA_SWEEP_HOUR_UTC.
	SourceDataSweepHourUTC int `json:"source_data_sweep_hour_utc"`

	// Assistant configures the in-app assistant (Jeeves). Off unless
	// JEEVES_ENABLED=true. The API key is read by the provider SDK directly
	// from ANTHROPIC_API_KEY and never stored here.
	Assistant AssistantConfig `json:"assistant"`
}

// AssistantConfig holds in-app assistant settings.
type AssistantConfig struct {
	Enabled bool   `json:"enabled"` // JEEVES_ENABLED
	Model   string `json:"model"`   // ASSISTANT_MODEL
	// WebMCP exposes the assistant's read-only tools to the browser's own
	// agent (no model or API key needed). WEBMCP_ENABLED.
	WebMCP bool `json:"webmcp"`
	// MaxRounds caps tool rounds per question; 0 means the ai-tooling
	// default. The range (0..20) is checked when the assistant is built at
	// startup. ASSISTANT_MAX_ROUNDS.
	MaxRounds int `json:"max_rounds"`
}

// DefaultAssistantModel is used when ASSISTANT_MODEL is unset.
const DefaultAssistantModel = "claude-opus-5"

// DefaultSourceDataSweepHourUTC is 3 AM US Eastern Standard Time.
const DefaultSourceDataSweepHourUTC = 8

// MaxSourceDataMaxAgeDays bounds SOURCE_DATA_MAX_AGE_DAYS (ten years). A value
// near 200000 days overflows time.Duration to a negative window, which would
// hide every count and fail every sweep.
const MaxSourceDataMaxAgeDays = 3650

// DefaultMessageRetentionSweepMinutes is the sweep cadence when retention is
// enabled but MESSAGE_RETENTION_SWEEP_MINUTES is unset or invalid.
const DefaultMessageRetentionSweepMinutes = 15

// ServerConfig holds HTTP server configuration
type ServerConfig struct {
	Port int    `json:"port"`
	Host string `json:"host"`
}

// DatabaseConfig holds database connection configuration
type DatabaseConfig struct {
	Host     string `json:"host"`
	Port     int    `json:"port"`
	Name     string `json:"name"`
	User     string `json:"user"`
	Password string `json:"password,omitempty"` // Will be overridden by env var
	SSLMode  string `json:"sslmode"`
}

// YouTubeConfig holds YouTube API configuration
type YouTubeConfig struct {
	APIKey string `json:"api_key"` // Will be overridden by env var

	// CacheTTLSeconds controls how long a fetched video's metadata is kept in
	// the in-memory YouTube response cache before it's re-fetched from the
	// API. Default is 6 hours — see YOUTUBE_API_CACHE_TTL_SECONDS in .env.example.
	CacheTTLSeconds int `json:"cache_ttl_seconds"`

	// TrendingCacheTTLSeconds controls how long a page of YouTube's
	// most-popular chart (the Discover page's Trending feed) is cached.
	// Default is 1 hour — see YOUTUBE_TRENDING_CACHE_TTL_SECONDS.
	TrendingCacheTTLSeconds int `json:"trending_cache_ttl_seconds"`
}

// DefaultYouTubeCacheTTLSeconds is 6 hours, expressed in seconds.
const DefaultYouTubeCacheTTLSeconds = 6 * 60 * 60

// DefaultYouTubeTrendingCacheTTLSeconds is 1 hour, expressed in seconds. The
// chart moves through the day, so this is much shorter than the metadata TTL.
const DefaultYouTubeTrendingCacheTTLSeconds = 60 * 60

// LoggingConfig holds logging configuration
type LoggingConfig struct {
	Level  string `json:"level"`
	Format string `json:"format"`
}

// Load reads configuration from file and environment variables.
// If the config file is missing, returns sensible defaults (production uses env vars).
func Load(configPath string) (*Config, error) {
	cfg := Config{
		Server:  ServerConfig{Port: 8080, Host: ""},
		YouTube: YouTubeConfig{CacheTTLSeconds: DefaultYouTubeCacheTTLSeconds, TrendingCacheTTLSeconds: DefaultYouTubeTrendingCacheTTLSeconds},
	}

	// Read config file (optional in production where env vars provide all config)
	file, err := os.Open(configPath)
	if err != nil {
		if os.IsNotExist(err) {
			// No config file — use defaults + env vars
		} else {
			return nil, fmt.Errorf("failed to open config file: %w", err)
		}
	} else {
		defer file.Close()
		decoder := json.NewDecoder(file)
		if err := decoder.Decode(&cfg); err != nil {
			return nil, fmt.Errorf("failed to parse config file: %w", err)
		}
	}

	// Override with environment variables (for secrets)
	if dbPassword := os.Getenv("DATABASE_PASSWORD"); dbPassword != "" {
		cfg.Database.Password = dbPassword
	}

	if ytAPIKey := os.Getenv("YOUTUBE_API_KEY"); ytAPIKey != "" {
		cfg.YouTube.APIKey = ytAPIKey
	}

	if tmdbToken := os.Getenv("TMDB_API_READ_ACCESS_TOKEN"); tmdbToken != "" {
		cfg.TMDBReadAccessToken = tmdbToken
	}

	// Unlike getEnvInt (security.go), 0 is a valid value here — it disables
	// the YouTube response cache entirely — so parse directly rather than
	// treating 0 as "unset". An unset or invalid value falls back to
	// whatever's already in cfg.YouTube.CacheTTLSeconds (config file value,
	// or DefaultYouTubeCacheTTLSeconds set above).
	if ttlStr := os.Getenv("YOUTUBE_API_CACHE_TTL_SECONDS"); ttlStr != "" {
		if v, err := strconv.Atoi(ttlStr); err == nil && v >= 0 {
			cfg.YouTube.CacheTTLSeconds = v
		}
	}
	if ttlStr := os.Getenv("YOUTUBE_TRENDING_CACHE_TTL_SECONDS"); ttlStr != "" {
		if v, err := strconv.Atoi(ttlStr); err == nil && v >= 0 {
			cfg.YouTube.TrendingCacheTTLSeconds = v
		}
	}

	// SERVER_PORT moves the listen port (local verification slots run a second
	// backend beside the usual :8080). Not PORT: hosting platforms set that one.
	if v := os.Getenv("SERVER_PORT"); v != "" {
		if n, err := strconv.Atoi(v); err == nil && n > 0 && n < 65536 {
			cfg.Server.Port = n
		}
	}

	// Message retention: 0 / unset / invalid => unbounded (no application-side
	// sweep). Only a positive value enables pruning.
	if v := os.Getenv("MESSAGE_RETENTION_MAX"); v != "" {
		if n, err := strconv.Atoi(v); err == nil && n > 0 { // only a positive value enables pruning
			cfg.MessageRetentionMax = n
		}
	}
	cfg.MessageRetentionSweepMinutes = DefaultMessageRetentionSweepMinutes
	if v := os.Getenv("MESSAGE_RETENTION_SWEEP_MINUTES"); v != "" {
		if n, err := strconv.Atoi(v); err == nil && n > 0 {
			cfg.MessageRetentionSweepMinutes = n
		}
	}

	// Unset leaves 0, which keeps the domain's default window (config does not
	// import the domain, so the default lives in one place).
	if v := os.Getenv("SOURCE_DATA_MAX_AGE_DAYS"); v != "" {
		if n, err := strconv.Atoi(v); err == nil && n >= 1 && n <= MaxSourceDataMaxAgeDays {
			cfg.SourceDataMaxAgeDays = n
		}
	}
	// Only a value strconv.ParseBool reads as true enables the sweep; anything
	// else (unset, "no", a typo) leaves it off. main logs which state it chose.
	if v := os.Getenv("SOURCE_DATA_SWEEP_ENABLED"); v != "" {
		if b, err := strconv.ParseBool(v); err == nil {
			cfg.SourceDataSweepEnabled = b
		}
	}
	// 0 is a valid hour (midnight UTC), so parse directly instead of treating 0
	// as unset.
	cfg.SourceDataSweepHourUTC = DefaultSourceDataSweepHourUTC
	if v := os.Getenv("SOURCE_DATA_SWEEP_HOUR_UTC"); v != "" {
		if n, err := strconv.Atoi(v); err == nil && n >= 0 && n <= 23 {
			cfg.SourceDataSweepHourUTC = n
		}
	}

	if v := os.Getenv("JEEVES_ENABLED"); v != "" {
		cfg.Assistant.Enabled = v == "true" || v == "1"
	}
	if v := os.Getenv("ASSISTANT_MAX_ROUNDS"); v != "" {
		n, err := strconv.Atoi(v)
		if err != nil {
			return nil, fmt.Errorf("ASSISTANT_MAX_ROUNDS must be a whole number, got %q", v)
		}
		cfg.Assistant.MaxRounds = n
	}
	if v := os.Getenv("WEBMCP_ENABLED"); v != "" {
		cfg.Assistant.WebMCP = v == "true" || v == "1"
	}
	if v := os.Getenv("ASSISTANT_MODEL"); v != "" {
		cfg.Assistant.Model = v
	}
	if cfg.Assistant.Model == "" {
		cfg.Assistant.Model = DefaultAssistantModel
	}

	return &cfg, nil
}

// GetAddr returns the server address in host:port format
func (c *ServerConfig) GetAddr() string {
	return fmt.Sprintf("%s:%d", c.Host, c.Port)
}

// GetDSN returns the PostgreSQL connection string (Data Source Name)
// Prefers DATABASE_URL env var if set (for hosted databases like Neon)
func (c *DatabaseConfig) GetDSN() string {
	if url := os.Getenv("DATABASE_URL"); url != "" {
		return url
	}
	return fmt.Sprintf("host=%s port=%d user=%s password=%s dbname=%s sslmode=%s",
		c.Host, c.Port, c.User, c.Password, c.Name, c.SSLMode)
}
