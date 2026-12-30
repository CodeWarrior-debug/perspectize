package postgres

import (
	"strings"

	"github.com/CodeWarrior-debug/perspectize/backend/internal/core/domain"
	"gorm.io/gorm"
)

// applyContentFilter applies all ContentFilter predicates to a query rooted at
// the content table. Shared by GormContentRepository.List and
// GormPerspectiveMetricsRepository.ContentMetrics so both endpoints enforce
// identical filter semantics.
func applyContentFilter(query *gorm.DB, f *domain.ContentFilter, viewerID *int) *gorm.DB {
	if f == nil {
		return query
	}
	if f.ContentType != nil {
		query = query.Where("content_type = ?", strings.ToLower(string(*f.ContentType)))
	}
	if len(f.ContentTypes) > 0 {
		dbTypes := make([]string, len(f.ContentTypes))
		for i, ct := range f.ContentTypes {
			dbTypes[i] = contentTypeToDBValue(ct)
		}
		query = query.Where("content_type IN ?", dbTypes)
	}
	if f.MinLengthSeconds != nil {
		query = query.Where("length >= ?", *f.MinLengthSeconds)
	}
	if f.MaxLengthSeconds != nil {
		query = query.Where("length <= ?", *f.MaxLengthSeconds)
	}
	if f.Search != nil && *f.Search != "" {
		query = applyContentSearch(query, *f.Search, f.SearchFields)
	}
	query = applyPersonFilter(query, f.PersonID, f.PersonRole)
	query = applyMovieColumnFilters(query, f)
	query = applyBookColumnFilters(query, f)
	query = applyWebPageFilters(query, f)
	if f.ParentContentID != nil {
		query = query.Where("parent_content_id = ?", *f.ParentContentID)
	}
	if f.MinViewCount != nil {
		query = query.Where(statCountExpr("viewCount")+" >= ?", *f.MinViewCount)
	}
	if f.MaxViewCount != nil {
		query = query.Where(statCountExpr("viewCount")+" <= ?", *f.MaxViewCount)
	}
	if f.MinLikeCount != nil {
		query = query.Where(statCountExpr("likeCount")+" >= ?", *f.MinLikeCount)
	}
	if f.MaxLikeCount != nil {
		query = query.Where(statCountExpr("likeCount")+" <= ?", *f.MaxLikeCount)
	}
	query = applyFactFilters(query, f)
	if f.ChannelTitle != nil && *f.ChannelTitle != "" {
		query = query.Where("response->'items'->0->'snippet'->>'channelTitle' ILIKE ?", "%"+*f.ChannelTitle+"%")
	}
	if f.TagContains != nil && *f.TagContains != "" {
		query = query.Where("(response->'items'->0->'snippet'->'tags')::text ILIKE ?", "%"+*f.TagContains+"%")
	}
	if f.DescriptionSearch != nil && *f.DescriptionSearch != "" {
		query = query.Where("response->'items'->0->'snippet'->>'description' ILIKE ?", "%"+*f.DescriptionSearch+"%")
	}
	if f.AddedByUsername != nil && *f.AddedByUsername != "" {
		query = query.Where("added_by_user_id IN (SELECT id FROM users WHERE username ILIKE ?)", "%"+*f.AddedByUsername+"%")
	}
	// Perspective-count filter: counts what the viewer may see (public +
	// their own), the same scope as the perspectives list, so a row that
	// passes here has that many perspectives to compare.
	if f.MinPerspectiveCount != nil && *f.MinPerspectiveCount > 0 {
		visible, args := perspectiveAudience.readableSQL("", viewerID)
		args = append(args, *f.MinPerspectiveCount)
		query = query.Where(
			"(SELECT COUNT(*) FROM perspectives WHERE perspectives.content_id = content.id AND ("+visible+")) >= ?",
			args...)
	}
	if f.CreatedAfter != nil {
		query = query.Where("created_at >= ?", *f.CreatedAfter)
	}
	if f.CreatedBefore != nil {
		query = query.Where("created_at <= ?", *f.CreatedBefore)
	}
	if f.UpdatedAfter != nil {
		query = query.Where("updated_at >= ?", *f.UpdatedAfter)
	}
	if f.UpdatedBefore != nil {
		query = query.Where("updated_at <= ?", *f.UpdatedBefore)
	}
	return query
}
