package resolvers

import (
	"encoding/json"
	"strconv"

	"github.com/CodeWarrior-debug/perspectize/backend/internal/adapters/graphql/model"
	"github.com/CodeWarrior-debug/perspectize/backend/internal/core/domain"
)

// modelToFeelingKey maps a GraphQL feeling selector to its domain key.
func modelToFeelingKey(in *model.FeelingKeyInput) *domain.FeelingKey {
	if in == nil {
		return nil
	}
	return &domain.FeelingKey{
		Emoji: in.Emoji,
		Label: in.Label,
	}
}

// modelToMetricRef maps a GraphQL metric reference input to domain.MetricRef.
func modelToMetricRef(in *model.MetricRefInput) domain.MetricRef {
	if in == nil {
		return domain.MetricRef{}
	}
	return domain.MetricRef{
		Metric:  in.Metric,
		Feeling: modelToFeelingKey(in.Feeling),
	}
}

// modelToMetricColumn maps a GraphQL metric column input to domain.MetricColumn.
func modelToMetricColumn(in *model.MetricColumnInput) domain.MetricColumn {
	if in == nil {
		return domain.MetricColumn{}
	}
	return domain.MetricColumn{
		Ref:        modelToMetricRef(in.Metric),
		Aggregator: in.Aggregator,
	}
}

// modelToMetricColumnRange maps a GraphQL column range filter to domain.MetricColumnRange.
func modelToMetricColumnRange(in *model.MetricColumnRangeInput) domain.MetricColumnRange {
	if in == nil {
		return domain.MetricColumnRange{}
	}
	return domain.MetricColumnRange{
		Column: modelToMetricColumn(in.Column),
		Min:    in.Min,
		Max:    in.Max,
	}
}

// modelToMetricRange maps a GraphQL perspective metric range filter to domain.MetricRange.
func modelToMetricRange(in *model.MetricRangeInput) domain.MetricRange {
	if in == nil {
		return domain.MetricRange{}
	}
	return domain.MetricRange{
		Ref: modelToMetricRef(in.Metric),
		Min: in.Min,
		Max: in.Max,
	}
}

// modelToContentMetricsSort maps a GraphQL contentMetrics sort input to domain.ContentMetricsSort.
func modelToContentMetricsSort(in *model.ContentMetricsSortInput) *domain.ContentMetricsSort {
	if in == nil {
		return nil
	}
	var col *domain.MetricColumn
	if in.Column != nil {
		c := modelToMetricColumn(in.Column)
		col = &c
	}
	return &domain.ContentMetricsSort{
		Column:       col,
		ContentField: in.ContentField,
		Order:        in.Order,
	}
}

// modelToPerspectiveMetricSort maps a GraphQL perspective metric sort input to domain.PerspectiveMetricSort.
func modelToPerspectiveMetricSort(in *model.PerspectiveMetricSortInput) *domain.PerspectiveMetricSort {
	if in == nil {
		return nil
	}
	return &domain.PerspectiveMetricSort{
		Ref:   modelToMetricRef(in.Metric),
		Order: in.Order,
	}
}

// modelToPerspectiveFilter maps a GraphQL PerspectiveFilter to domain.PerspectiveFilter.
func modelToPerspectiveFilter(filter *model.PerspectiveFilter) *domain.PerspectiveFilter {
	if filter == nil {
		return nil
	}
	out := &domain.PerspectiveFilter{
		UserID:       filter.UserID,
		ContentID:    filter.ContentID,
		Privacy:      filter.Privacy,
		Scope:        filter.Scope,
		ContentTypes: filter.ContentTypes,
		Search:       filter.Search,
	}
	if len(filter.MetricRanges) > 0 {
		out.MetricRanges = make([]domain.MetricRange, len(filter.MetricRanges))
		for i, mr := range filter.MetricRanges {
			out.MetricRanges[i] = modelToMetricRange(mr)
		}
	}
	return out
}

// modelToContentFilter maps a GraphQL ContentFilter to domain.ContentFilter.
func modelToContentFilter(filter *model.ContentFilter) *domain.ContentFilter {
	if filter == nil {
		return nil
	}
	out := &domain.ContentFilter{
		ContentType:           filter.ContentType,
		ContentTypes:          filter.ContentTypes,
		MinLengthSeconds:      filter.MinLengthSeconds,
		MaxLengthSeconds:      filter.MaxLengthSeconds,
		Search:                filter.Search,
		SearchFields:          filter.SearchFields,
		PersonID:              filter.PersonID,
		PersonRole:            filter.PersonRole,
		GenreContains:         filter.GenreContains,
		CastContains:          filter.CastContains,
		AgeRating:             filter.AgeRating,
		ReleasedAfter:         filter.ReleasedAfter,
		ReleasedBefore:        filter.ReleasedBefore,
		MinBoxOffice:          filter.MinBoxOffice,
		MaxBoxOffice:          filter.MaxBoxOffice,
		MinTmdbScore:          filter.MinTmdbScore,
		MaxTmdbScore:          filter.MaxTmdbScore,
		AuthorContains:        filter.AuthorContains,
		MinPublishYear:        filter.MinPublishYear,
		MaxPublishYear:        filter.MaxPublishYear,
		MinPages:              filter.MinPages,
		MaxPages:              filter.MaxPages,
		MinBookRating:         filter.MinBookRating,
		MaxBookRating:         filter.MaxBookRating,
		ParentContentID:       filter.ParentContentID,
		MinViewCount:          filter.MinViewCount,
		MaxViewCount:          filter.MaxViewCount,
		MinLikeCount:          filter.MinLikeCount,
		MaxLikeCount:          filter.MaxLikeCount,
		PublishedAfter:        filter.PublishedAfter,
		PublishedBefore:       filter.PublishedBefore,
		ChannelTitle:          filter.ChannelTitle,
		TagContains:           filter.TagContains,
		DescriptionSearch:     filter.DescriptionSearch,
		AddedByUsername:       filter.AddedByUsername,
		MinPerspectiveCount:   filter.MinPerspectiveCount,
		CreatedAfter:          filter.CreatedAfter,
		CreatedBefore:         filter.CreatedBefore,
		UpdatedAfter:          filter.UpdatedAfter,
		UpdatedBefore:         filter.UpdatedBefore,
		WebPageSiteContains:   filter.WebPageSiteContains,
		WebPageAuthorContains: filter.WebPageAuthorContains,
	}
	applyWebPageFilterInput(filter, out)
	return out
}

// modelToContentMetricsParams maps GraphQL contentMetrics arguments to domain.ContentMetricsParams.
func modelToContentMetricsParams(
	columns []*model.MetricColumnInput,
	filter *model.ContentFilter,
	columnRanges []*model.MetricColumnRangeInput,
	minContributors *int,
	sort *model.ContentMetricsSortInput,
	first *int,
	after *string,
	last *int,
	before *string,
	includeTotalCount *bool,
	scope *domain.ContentMetricsScope,
	gatherAll *bool,
	viewerID *int,
) domain.ContentMetricsParams {
	cols := make([]domain.MetricColumn, len(columns))
	for i, c := range columns {
		cols[i] = modelToMetricColumn(c)
	}
	var ranges []domain.MetricColumnRange
	if len(columnRanges) > 0 {
		ranges = make([]domain.MetricColumnRange, len(columnRanges))
		for i, cr := range columnRanges {
			ranges[i] = modelToMetricColumnRange(cr)
		}
	}
	minContrib := 0
	if minContributors != nil {
		minContrib = *minContributors
	}
	incTotal := false
	if includeTotalCount != nil {
		incTotal = *includeTotalCount
	}
	sc := domain.ContentMetricsScopeEveryone
	if scope != nil {
		sc = *scope
	}
	ga := false
	if gatherAll != nil {
		ga = *gatherAll
	}
	return domain.ContentMetricsParams{
		Columns:           cols,
		Filter:            modelToContentFilter(filter),
		ColumnRanges:      ranges,
		MinContributors:   minContrib,
		Sort:              modelToContentMetricsSort(sort),
		First:             first,
		After:             after,
		Last:              last,
		Before:            before,
		IncludeTotalCount: incTotal,
		Scope:             sc,
		GatherAll:         ga,
		ViewerID:          viewerID,
	}
}

// contentMetricsPageToModel converts a domain.ContentMetricsPage to its GraphQL model.
func contentMetricsPageToModel(page *domain.ContentMetricsPage) *model.ContentMetricsPage {
	if page == nil {
		return nil
	}
	items := make([]*model.ContentMetricsRow, len(page.Items))
	for i, row := range page.Items {
		if row == nil {
			continue
		}
		var contentModel *model.Content
		if row.Content != nil {
			contentModel = domainToModel(row.Content)
		}
		cells := make([]*model.MetricCell, len(row.Cells))
		for j, cell := range row.Cells {
			var allModel *model.MetricAggregates
			if cell.All != nil {
				allModel = &model.MetricAggregates{
					Count:  cell.All.Count,
					Avg:    cell.All.Avg,
					Median: cell.All.Median,
					Min:    cell.All.Min,
					Max:    cell.All.Max,
					Stddev: cell.All.StdDev,
				}
			}
			cells[j] = &model.MetricCell{
				Value:     cell.Value,
				N:         cell.N,
				LowSample: cell.LowSample,
				Mine:      cell.Mine,
				All:       allModel,
			}
		}
		var minePerspectiveID *string
		if row.MinePerspectiveID != nil {
			s := strconv.Itoa(*row.MinePerspectiveID)
			minePerspectiveID = &s
		}
		items[i] = &model.ContentMetricsRow{
			Content:           contentModel,
			Contributors:      row.Contributors,
			Cells:             cells,
			MinePerspectiveID: minePerspectiveID,
			MinePrivacy:       row.MinePrivacy,
		}
	}
	return &model.ContentMetricsPage{
		Items:      items,
		PageInfo:   pageInfoToModel(page.HasNext, page.HasPrev, page.StartCursor, page.EndCursor),
		TotalCount: page.TotalCount,
		Scope:      page.Scope,
	}
}

// perspectiveModelToMetricSource converts a GraphQL model.Perspective back into a
// minimal *domain.Perspective so MetricValues can evaluate ValueOf in-memory.
func perspectiveModelToMetricSource(obj *model.Perspective) *domain.Perspective {
	if obj == nil {
		return nil
	}
	p := &domain.Perspective{
		Quality:    obj.Quality,
		Agreement:  obj.Agreement,
		Importance: obj.Importance,
		Confidence: obj.Confidence,
	}
	if len(obj.CustomFields) > 0 {
		if raw, err := json.Marshal(obj.CustomFields); err == nil {
			p.CustomFields = raw
		}
	}
	if len(obj.Feelings) > 0 {
		p.Feelings = make([]domain.FeelingEntry, 0, len(obj.Feelings))
		for _, f := range obj.Feelings {
			if f == nil {
				continue
			}
			entry := domain.FeelingEntry{
				Emoji:     f.Emoji,
				Intensity: f.Intensity,
				Note:      f.Note,
			}
			if f.Label != nil {
				entry.Label = *f.Label
			}
			p.Feelings = append(p.Feelings, entry)
		}
	}
	return p
}
