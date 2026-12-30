package roundtrips

import (
	"fmt"
	"math"
	"strconv"
	"testing"
	"time"

	"github.com/stretchr/testify/require"
)

const contentMetricsQuery = `query ContentMetrics(
  $columns: [MetricColumnInput!]!
  $filter: ContentFilter
  $columnRanges: [MetricColumnRangeInput!]
  $minContributors: Int
  $sort: ContentMetricsSortInput
  $first: Int
  $after: String
  $last: Int
  $before: String
  $includeTotalCount: Boolean
  $scope: ContentMetricsScope
  $gatherAll: Boolean
) {
  contentMetrics(
    columns: $columns
    filter: $filter
    columnRanges: $columnRanges
    minContributors: $minContributors
    sort: $sort
    first: $first
    after: $after
    last: $last
    before: $before
    includeTotalCount: $includeTotalCount
    scope: $scope
    gatherAll: $gatherAll
  ) {
    scope
    totalCount
    pageInfo {
      hasNextPage
      hasPreviousPage
      startCursor
      endCursor
    }
    items {
      contributors
      minePerspectiveID
      minePrivacy
      content {
        id
        name
        contentType
      }
      cells {
        value
        n
        lowSample
        mine
        all {
          count
          avg
          median
          min
          max
          stddev
        }
      }
    }
  }
}`

const perspectivesMetricsQuery = `query PerspectivesMetrics(
  $first: Int
  $after: String
  $includeTotalCount: Boolean
  $filter: PerspectiveFilter
  $metricSort: PerspectiveMetricSortInput
  $metrics: [MetricRefInput!]!
) {
  perspectives(
    first: $first
    after: $after
    includeTotalCount: $includeTotalCount
    filter: $filter
    metricSort: $metricSort
  ) {
    totalCount
    pageInfo {
      hasNextPage
      hasPreviousPage
      startCursor
      endCursor
    }
    items {
      id
      userID
      privacy
      user {
        id
      }
      content {
        id
      }
      metricValues(metrics: $metrics)
    }
  }
}`

type metricAggregatesPayload struct {
	Count  int      `json:"count"`
	Avg    *float64 `json:"avg"`
	Median *float64 `json:"median"`
	Min    *float64 `json:"min"`
	Max    *float64 `json:"max"`
	Stddev *float64 `json:"stddev"`
}

type metricCellPayload struct {
	Value     *float64                 `json:"value"`
	N         int                      `json:"n"`
	LowSample bool                     `json:"lowSample"`
	Mine      *float64                 `json:"mine"`
	All       *metricAggregatesPayload `json:"all"`
}

type contentMetricsRowPayload struct {
	Contributors      int     `json:"contributors"`
	MinePerspectiveID *string `json:"minePerspectiveID"`
	MinePrivacy       *string `json:"minePrivacy"`
	Content           struct {
		ID          string `json:"id"`
		Name        string `json:"name"`
		ContentType string `json:"contentType"`
	} `json:"content"`
	Cells []metricCellPayload `json:"cells"`
}

type pageInfoPayload struct {
	HasNextPage     bool    `json:"hasNextPage"`
	HasPreviousPage bool    `json:"hasPreviousPage"`
	StartCursor     *string `json:"startCursor"`
	EndCursor       *string `json:"endCursor"`
}

type contentMetricsPagePayload struct {
	Scope      string                     `json:"scope"`
	TotalCount *int                       `json:"totalCount"`
	PageInfo   pageInfoPayload            `json:"pageInfo"`
	Items      []contentMetricsRowPayload `json:"items"`
}

type perspectivesMetricsPagePayload struct {
	TotalCount *int            `json:"totalCount"`
	PageInfo   pageInfoPayload `json:"pageInfo"`
	Items      []struct {
		ID      string `json:"id"`
		UserID  string `json:"userID"`
		Privacy string `json:"privacy"`
		User    *struct {
			ID string `json:"id"`
		} `json:"user"`
		Content *struct {
			ID string `json:"id"`
		} `json:"content"`
		MetricValues []*float64 `json:"metricValues"`
	} `json:"items"`
}

func createPerspectiveWith(h *harness, token string, fields map[string]any) perspectiveResult {
	h.t.Helper()
	input := map[string]any{"userID": 0}
	for k, v := range fields {
		input[k] = v
	}
	data := h.gql(token, createPerspectiveMutation, map[string]any{"input": input})
	return decode[perspectiveResult](h.t, data, "createPerspective")
}

func createClaimForTest(h *harness, token string, text, privacy string) string {
	h.t.Helper()
	input := map[string]any{
		"text":   text,
		"userID": 0,
	}
	if privacy != "" {
		input["privacy"] = privacy
	}
	data := h.gql(token, `mutation($input: CreateClaimInput!) { createClaim(input: $input) { id } }`, map[string]any{"input": input})
	c := decode[struct {
		ID string `json:"id"`
	}](h.t, data, "createClaim")
	h.trackContent(c.ID)
	return c.ID
}

func metricCol(metric string, agg string) map[string]any {
	return map[string]any{
		"metric":     map[string]any{"metric": metric},
		"aggregator": agg,
	}
}

func feelingCol(emoji string, agg string) map[string]any {
	return map[string]any{
		"metric": map[string]any{
			"metric":  "FEELING",
			"feeling": map[string]any{"emoji": emoji},
		},
		"aggregator": agg,
	}
}

func requireFloatPtr(t *testing.T, got *float64, want float64) {
	t.Helper()
	require.NotNil(t, got)
	require.InDelta(t, want, *got, 1e-6)
}

func TestContentMetricsPage(t *testing.T) {
	h := newHarness(t)
	u1, tok1 := h.user("cmp1")
	_, tok2 := h.user("cmp2")
	_, tok3 := h.user("cmp3")
	_, tok4 := h.user("cmp4")
	tag := fmt.Sprintf("cmpage-%d", time.Now().UnixNano())

	c1 := h.content(u1, tag+"-1")
	c2 := h.content(u1, tag+"-2")

	createPerspectiveWith(h, tok1, map[string]any{
		"contentID":    c1,
		"quality":      8000,
		"agreement":    6000,
		"importance":   4000,
		"confidence":   9000,
		"customFields": map[string]any{"clarity": 7000},
		"feelings":     []map[string]any{{"emoji": "🥰", "intensity": 8000}},
	})
	createPerspectiveWith(h, tok2, map[string]any{
		"contentID":    c1,
		"quality":      6000,
		"agreement":    8000,
		"importance":   5000,
		"confidence":   7000,
		"customFields": map[string]any{"clarity": 5000},
		"feelings":     []map[string]any{{"emoji": "🥰", "intensity": 6000}},
	})
	createPerspectiveWith(h, tok3, map[string]any{
		"contentID":  c1,
		"quality":    10000,
		"agreement":  10000,
		"importance": 6000,
		"confidence": 5000,
	})
	createPerspectiveWith(h, tok4, map[string]any{
		"contentID":  c1,
		"quality":    4000,
		"agreement":  4000,
		"importance": 7000,
		"confidence": 3000,
	})

	h.warm(tok1)

	vars := map[string]any{
		"columns": []map[string]any{
			metricCol("QUALITY", "AVG"),
			metricCol("AGREEMENT", "MEDIAN"),
			metricCol("IMPORTANCE", "MIN"),
			metricCol("CONFIDENCE", "MAX"),
			metricCol("CLARITY", "AVG"),
			feelingCol("🥰", "AVG"),
		},
		"filter":            map[string]any{"search": tag},
		"includeTotalCount": true,
		"sort":              map[string]any{"contentField": "NAME", "order": "ASC"},
	}

	data := h.roundTrips(1, tok1, contentMetricsQuery, vars)
	page := decode[contentMetricsPagePayload](t, data, "contentMetrics")

	require.Equal(t, "EVERYONE", page.Scope)
	require.NotNil(t, page.TotalCount)
	require.Equal(t, 2, *page.TotalCount)
	require.Len(t, page.Items, 2)

	row1 := page.Items[0]
	require.Equal(t, strconv.Itoa(c1), row1.Content.ID)
	require.Equal(t, 4, row1.Contributors)
	require.Len(t, row1.Cells, 6)

	// Standard dimensions (n = 4 >= 3 -> lowSample false)
	requireFloatPtr(t, row1.Cells[0].Value, 7000)
	require.Equal(t, 4, row1.Cells[0].N)
	require.False(t, row1.Cells[0].LowSample)
	requireFloatPtr(t, row1.Cells[0].Mine, 8000)

	requireFloatPtr(t, row1.Cells[1].Value, 7000)
	require.Equal(t, 4, row1.Cells[1].N)
	require.False(t, row1.Cells[1].LowSample)

	requireFloatPtr(t, row1.Cells[2].Value, 4000)
	require.Equal(t, 4, row1.Cells[2].N)
	require.False(t, row1.Cells[2].LowSample)

	requireFloatPtr(t, row1.Cells[3].Value, 9000)
	require.Equal(t, 4, row1.Cells[3].N)
	require.False(t, row1.Cells[3].LowSample)

	// Optional dimension CLARITY (n = 2 < 3 -> lowSample true)
	requireFloatPtr(t, row1.Cells[4].Value, 6000)
	require.Equal(t, 2, row1.Cells[4].N)
	require.True(t, row1.Cells[4].LowSample)
	requireFloatPtr(t, row1.Cells[4].Mine, 7000)

	// FEELING 🥰 (n = 2 < 3 -> lowSample true)
	requireFloatPtr(t, row1.Cells[5].Value, 7000)
	require.Equal(t, 2, row1.Cells[5].N)
	require.True(t, row1.Cells[5].LowSample)
	requireFloatPtr(t, row1.Cells[5].Mine, 8000)

	// Unrated content c2
	row2 := page.Items[1]
	require.Equal(t, strconv.Itoa(c2), row2.Content.ID)
	require.Equal(t, 0, row2.Contributors)
	for _, cell := range row2.Cells {
		require.Nil(t, cell.Value)
		require.Equal(t, 0, cell.N)
		require.True(t, cell.LowSample)
		require.Nil(t, cell.Mine)
	}
}

func TestContentMetricsOneVotePerUser(t *testing.T) {
	h := newHarness(t)
	u1, tok1 := h.user("ovpu1")
	_, tok2 := h.user("ovpu2")
	tag := fmt.Sprintf("ovpu-%d", time.Now().UnixNano())

	cBoth := h.content(u1, tag+"-both")
	cPrivOnly := h.content(u1, tag+"-priv")

	pubP := createPerspectiveWith(h, tok1, map[string]any{
		"contentID": cBoth,
		"quality":   8000,
		"privacy":   "PUBLIC",
	})
	createPerspectiveWith(h, tok1, map[string]any{
		"contentID": cBoth,
		"quality":   2000,
		"privacy":   "PRIVATE",
	})
	privOnlyP := createPerspectiveWith(h, tok1, map[string]any{
		"contentID": cPrivOnly,
		"quality":   4000,
		"privacy":   "PRIVATE",
	})

	h.warm(tok1)
	h.warm(tok2)

	vars := map[string]any{
		"columns":         []map[string]any{metricCol("QUALITY", "AVG")},
		"filter":          map[string]any{"search": tag},
		"minContributors": 0,
		"scope":           "EVERYONE",
		"sort":            map[string]any{"contentField": "NAME", "order": "ASC"},
	}

	// Owner views both items.
	ownerData := h.roundTrips(1, tok1, contentMetricsQuery, vars)
	ownerPage := decode[contentMetricsPagePayload](t, ownerData, "contentMetrics")
	require.Len(t, ownerPage.Items, 2)

	bothRow := ownerPage.Items[0]
	require.Equal(t, strconv.Itoa(cBoth), bothRow.Content.ID)
	require.Equal(t, 1, bothRow.Contributors)
	requireFloatPtr(t, bothRow.Cells[0].Value, 8000)
	require.Equal(t, 1, bothRow.Cells[0].N)
	requireFloatPtr(t, bothRow.Cells[0].Mine, 8000)
	require.NotNil(t, bothRow.MinePrivacy)
	require.Equal(t, "PUBLIC", *bothRow.MinePrivacy)
	require.NotNil(t, bothRow.MinePerspectiveID)
	require.Equal(t, pubP.ID, *bothRow.MinePerspectiveID)

	privRow := ownerPage.Items[1]
	require.Equal(t, strconv.Itoa(cPrivOnly), privRow.Content.ID)
	require.Equal(t, 0, privRow.Contributors)
	require.Nil(t, privRow.Cells[0].Value)
	require.Equal(t, 0, privRow.Cells[0].N)
	requireFloatPtr(t, privRow.Cells[0].Mine, 4000)
	require.NotNil(t, privRow.MinePrivacy)
	require.Equal(t, "PRIVATE", *privRow.MinePrivacy)
	require.NotNil(t, privRow.MinePerspectiveID)
	require.Equal(t, privOnlyP.ID, *privRow.MinePerspectiveID)

	// Another viewer sees the same shared value and nil mine.
	otherData := h.roundTrips(1, tok2, contentMetricsQuery, vars)
	otherPage := decode[contentMetricsPagePayload](t, otherData, "contentMetrics")
	require.Len(t, otherPage.Items, 2)

	require.Equal(t, 1, otherPage.Items[0].Contributors)
	requireFloatPtr(t, otherPage.Items[0].Cells[0].Value, 8000)
	require.Nil(t, otherPage.Items[0].Cells[0].Mine)
	require.Nil(t, otherPage.Items[0].MinePrivacy)
	require.Nil(t, otherPage.Items[0].MinePerspectiveID)

	require.Equal(t, 0, otherPage.Items[1].Contributors)
	require.Nil(t, otherPage.Items[1].Cells[0].Value)
	require.Nil(t, otherPage.Items[1].Cells[0].Mine)
	require.Nil(t, otherPage.Items[1].MinePrivacy)
	require.Nil(t, otherPage.Items[1].MinePerspectiveID)
}

func TestContentMetricsGatherAllDoesNotChangeOrder(t *testing.T) {
	h := newHarness(t)
	u1, tok1 := h.user("ga1")
	_, tok2 := h.user("ga2")
	_, tok3 := h.user("ga3")
	tag := fmt.Sprintf("ga-%d", time.Now().UnixNano())

	c3 := h.content(u1, tag+"-3") // [2000, 6000, 10000] -> avg 6000
	c2 := h.content(u1, tag+"-2") // [5000, 9000] -> avg 7000
	c1 := h.content(u1, tag+"-1") // [5000] -> avg 5000, stddev nil
	c0 := h.content(u1, tag+"-0") // 0 ratings

	for _, r := range []struct {
		tok string
		cid int
		q   int
	}{
		{tok1, c3, 2000}, {tok2, c3, 6000}, {tok3, c3, 10000},
		{tok1, c2, 5000}, {tok2, c2, 9000},
		{tok1, c1, 5000},
	} {
		createPerspectiveWith(h, r.tok, map[string]any{"contentID": r.cid, "quality": r.q})
	}
	h.warm(tok1)

	collect := func(gatherAll bool) []contentMetricsPagePayload {
		var pages []contentMetricsPagePayload
		var after any
		for i := 0; i < 5; i++ {
			vars := map[string]any{
				"columns":   []map[string]any{metricCol("QUALITY", "AVG")},
				"filter":    map[string]any{"search": tag},
				"sort":      map[string]any{"column": metricCol("QUALITY", "AVG"), "order": "DESC"},
				"first":     2,
				"after":     after,
				"gatherAll": gatherAll,
			}
			data := h.roundTrips(1, tok1, contentMetricsQuery, vars)
			p := decode[contentMetricsPagePayload](t, data, "contentMetrics")
			pages = append(pages, p)
			if !p.PageInfo.HasNextPage {
				return pages
			}
			after = *p.PageInfo.EndCursor
		}
		t.Fatalf("pagination did not terminate")
		return nil
	}

	plain := collect(false)
	gathered := collect(true)
	require.Len(t, plain, 2)
	require.Len(t, gathered, 2)

	var gotIDs []string
	var gotCells []metricCellPayload
	for pIdx := range plain {
		require.Equal(t, plain[pIdx].PageInfo, gathered[pIdx].PageInfo)
		require.Len(t, gathered[pIdx].Items, len(plain[pIdx].Items))
		for rIdx := range plain[pIdx].Items {
			pRow := plain[pIdx].Items[rIdx]
			gRow := gathered[pIdx].Items[rIdx]
			require.Equal(t, pRow.Content.ID, gRow.Content.ID)
			require.Equal(t, pRow.Cells[0].Value, gRow.Cells[0].Value)
			require.Nil(t, pRow.Cells[0].All)
			require.NotNil(t, gRow.Cells[0].All)
			gotIDs = append(gotIDs, gRow.Content.ID)
			gotCells = append(gotCells, gRow.Cells[0])
		}
	}

	require.Equal(t, []string{
		strconv.Itoa(c2),
		strconv.Itoa(c3),
		strconv.Itoa(c1),
		strconv.Itoa(c0),
	}, gotIDs)

	// c2: [5000, 9000] -> stddev = 2000
	require.Equal(t, 2, gotCells[0].All.Count)
	requireFloatPtr(t, gotCells[0].All.Avg, 7000)
	requireFloatPtr(t, gotCells[0].All.Median, 7000)
	requireFloatPtr(t, gotCells[0].All.Min, 5000)
	requireFloatPtr(t, gotCells[0].All.Max, 9000)
	requireFloatPtr(t, gotCells[0].All.Stddev, 2000)

	// c3: [2000, 6000, 10000] -> stddev = sqrt((4000^2 + 0 + 4000^2)/3)
	require.Equal(t, 3, gotCells[1].All.Count)
	requireFloatPtr(t, gotCells[1].All.Avg, 6000)
	requireFloatPtr(t, gotCells[1].All.Median, 6000)
	requireFloatPtr(t, gotCells[1].All.Min, 2000)
	requireFloatPtr(t, gotCells[1].All.Max, 10000)
	requireFloatPtr(t, gotCells[1].All.Stddev, math.Sqrt(32000000.0/3.0))

	// c1: [5000] -> n < 2 => stddev nil
	require.Equal(t, 1, gotCells[2].All.Count)
	requireFloatPtr(t, gotCells[2].All.Avg, 5000)
	requireFloatPtr(t, gotCells[2].All.Median, 5000)
	requireFloatPtr(t, gotCells[2].All.Min, 5000)
	requireFloatPtr(t, gotCells[2].All.Max, 5000)
	require.Nil(t, gotCells[2].All.Stddev)

	// c0: no ratings
	require.Equal(t, 0, gotCells[3].All.Count)
	require.Nil(t, gotCells[3].All.Avg)
	require.Nil(t, gotCells[3].All.Median)
	require.Nil(t, gotCells[3].All.Min)
	require.Nil(t, gotCells[3].All.Max)
	require.Nil(t, gotCells[3].All.Stddev)
}

func TestContentMetricsScopeMine(t *testing.T) {
	h := newHarness(t)
	u1, tok1 := h.user("sm1")
	u2, tok2 := h.user("sm2")
	tag := fmt.Sprintf("sm-%d", time.Now().UnixNano())

	cA := h.content(u1, tag+"-A")
	cB := h.content(u1, tag+"-B")
	cC := h.content(u2, tag+"-C")

	createPerspectiveWith(h, tok1, map[string]any{"contentID": cA, "quality": 7000, "privacy": "PUBLIC"})
	createPerspectiveWith(h, tok1, map[string]any{"contentID": cA, "quality": 3000, "privacy": "PRIVATE"})
	createPerspectiveWith(h, tok1, map[string]any{"contentID": cB, "quality": 6000, "privacy": "PRIVATE"})
	createPerspectiveWith(h, tok2, map[string]any{"contentID": cC, "quality": 9000, "privacy": "PUBLIC"})

	h.warm(tok1)

	vars := map[string]any{
		"columns":         []map[string]any{metricCol("QUALITY", "AVG")},
		"filter":          map[string]any{"search": tag},
		"minContributors": 1,
		"scope":           "MINE",
		"sort":            map[string]any{"contentField": "NAME", "order": "ASC"},
	}

	data := h.roundTrips(1, tok1, contentMetricsQuery, vars)
	page := decode[contentMetricsPagePayload](t, data, "contentMetrics")
	require.Equal(t, "MINE", page.Scope)
	require.Len(t, page.Items, 2)

	// Item A: public wins over private.
	require.Equal(t, strconv.Itoa(cA), page.Items[0].Content.ID)
	require.Equal(t, 1, page.Items[0].Contributors)
	requireFloatPtr(t, page.Items[0].Cells[0].Value, 7000)
	require.NotNil(t, page.Items[0].MinePrivacy)
	require.Equal(t, "PUBLIC", *page.Items[0].MinePrivacy)

	// Item B: private-only included for viewer.
	require.Equal(t, strconv.Itoa(cB), page.Items[1].Content.ID)
	require.Equal(t, 1, page.Items[1].Contributors)
	requireFloatPtr(t, page.Items[1].Cells[0].Value, 6000)
	require.NotNil(t, page.Items[1].MinePrivacy)
	require.Equal(t, "PRIVATE", *page.Items[1].MinePrivacy)

	// Anonymous scope: MINE costs 0 round trips and returns empty items.
	anonData := h.roundTrips(0, "", contentMetricsQuery, vars)
	anonPage := decode[contentMetricsPagePayload](t, anonData, "contentMetrics")
	require.Equal(t, "MINE", anonPage.Scope)
	require.Empty(t, anonPage.Items)
	require.Nil(t, anonPage.TotalCount)

	// Anonymous scope: MINE with includeTotalCount returns totalCount == 0 in 0 round trips.
	anonCountVars := map[string]any{
		"columns":           []map[string]any{metricCol("QUALITY", "AVG")},
		"filter":            map[string]any{"search": tag},
		"minContributors":   1,
		"scope":             "MINE",
		"includeTotalCount": true,
	}
	anonCountData := h.roundTrips(0, "", contentMetricsQuery, anonCountVars)
	anonCountPage := decode[contentMetricsPagePayload](t, anonCountData, "contentMetrics")
	require.Equal(t, "MINE", anonCountPage.Scope)
	require.Empty(t, anonCountPage.Items)
	require.NotNil(t, anonCountPage.TotalCount)
	require.Equal(t, 0, *anonCountPage.TotalCount)
}

func TestContentMetricsSortByStddevAndAddedByAcrossCursor(t *testing.T) {
	t.Run("STDDEV DESC and ASC across cursor with nulls last", func(t *testing.T) {
		h := newHarness(t)
		u1, tok1 := h.user("sd1")
		_, tok2 := h.user("sd2")
		tag := fmt.Sprintf("sd-%d", time.Now().UnixNano())

		cHigh := h.content(u1, tag+"-high")   // agreement [1000, 9000] -> stddev 4000
		cMid := h.content(u1, tag+"-mid")     // agreement [3000, 7000] -> stddev 2000
		cZero := h.content(u1, tag+"-zero")   // agreement [5000, 5000] -> stddev 0
		cOne := h.content(u1, tag+"-one")     // agreement [6000] (n=1 -> stddev nil)
		cEmpty := h.content(u1, tag+"-empty") // no agreement (n=0 -> stddev nil)

		for _, r := range []struct {
			tok string
			cid int
			ag  *int
			q   *int
		}{
			{tok1, cHigh, intPtr(1000), nil}, {tok2, cHigh, intPtr(9000), nil},
			{tok1, cMid, intPtr(3000), nil}, {tok2, cMid, intPtr(7000), nil},
			{tok1, cZero, intPtr(5000), nil}, {tok2, cZero, intPtr(5000), nil},
			{tok1, cOne, intPtr(6000), nil},
			{tok1, cEmpty, nil, intPtr(5000)},
		} {
			fields := map[string]any{"contentID": r.cid}
			if r.ag != nil {
				fields["agreement"] = *r.ag
			}
			if r.q != nil {
				fields["quality"] = *r.q
			}
			createPerspectiveWith(h, r.tok, fields)
		}
		h.warm(tok1)

		collectAll := func(order string) []contentMetricsRowPayload {
			var rows []contentMetricsRowPayload
			var after any
			for i := 0; i < 6; i++ {
				vars := map[string]any{
					"columns": []map[string]any{metricCol("AGREEMENT", "STDDEV")},
					"filter":  map[string]any{"search": tag},
					"sort":    map[string]any{"column": metricCol("AGREEMENT", "STDDEV"), "order": order},
					"first":   2,
					"after":   after,
				}
				data := h.roundTrips(1, tok1, contentMetricsQuery, vars)
				p := decode[contentMetricsPagePayload](t, data, "contentMetrics")
				rows = append(rows, p.Items...)
				if !p.PageInfo.HasNextPage {
					return rows
				}
				after = *p.PageInfo.EndCursor
			}
			t.Fatalf("pagination did not terminate")
			return nil
		}

		extractIDs := func(rows []contentMetricsRowPayload) []string {
			ids := make([]string, len(rows))
			for i, r := range rows {
				ids[i] = r.Content.ID
			}
			return ids
		}

		descRows := collectAll("DESC")
		require.Len(t, descRows, 5)
		require.Equal(t, []string{strconv.Itoa(cHigh), strconv.Itoa(cMid), strconv.Itoa(cZero)}, extractIDs(descRows[:3]))
		require.Nil(t, descRows[3].Cells[0].Value)
		require.Nil(t, descRows[4].Cells[0].Value)
		require.ElementsMatch(t, []string{strconv.Itoa(cOne), strconv.Itoa(cEmpty)}, extractIDs(descRows[3:]))

		ascRows := collectAll("ASC")
		require.Len(t, ascRows, 5)
		require.Equal(t, []string{strconv.Itoa(cZero), strconv.Itoa(cMid), strconv.Itoa(cHigh)}, extractIDs(ascRows[:3]))
		require.Nil(t, ascRows[3].Cells[0].Value)
		require.Nil(t, ascRows[4].Cells[0].Value)
		require.ElementsMatch(t, []string{strconv.Itoa(cOne), strconv.Itoa(cEmpty)}, extractIDs(ascRows[3:]))
	})

	t.Run("contentField ADDED_BY ASC across cursor", func(t *testing.T) {
		h := newHarness(t)
		uA, tokA := h.user("aaa")
		uM, _ := h.user("mmm")
		uZ, _ := h.user("zzz")
		tag := fmt.Sprintf("abcm-%d", time.Now().UnixNano())

		var want []string
		for _, uid := range []int{uA, uM, uZ} {
			for i := 0; i < 2; i++ {
				want = append(want, strconv.Itoa(h.content(uid, fmt.Sprintf("%s-%d-%d", tag, uid, i))))
			}
		}
		h.warm(tokA)

		var got []string
		var after any
		for i := 0; i < 6; i++ {
			vars := map[string]any{
				"columns": []map[string]any{metricCol("QUALITY", "COUNT")},
				"filter":  map[string]any{"search": tag},
				"sort":    map[string]any{"contentField": "ADDED_BY", "order": "ASC"},
				"first":   2,
				"after":   after,
			}
			data := h.roundTrips(1, tokA, contentMetricsQuery, vars)
			p := decode[contentMetricsPagePayload](t, data, "contentMetrics")
			for _, it := range p.Items {
				got = append(got, it.Content.ID)
			}
			if !p.PageInfo.HasNextPage {
				break
			}
			after = *p.PageInfo.EndCursor
		}
		require.Equal(t, want, got)
	})
}

func TestContentMetricsBackwardPagination(t *testing.T) {
	h := newHarness(t)
	u1, tok1 := h.user("bwp")
	tag := fmt.Sprintf("bwp-%d", time.Now().UnixNano())

	for i := 1; i <= 5; i++ {
		cid := h.content(u1, fmt.Sprintf("%s-%d", tag, i))
		createPerspectiveWith(h, tok1, map[string]any{"contentID": cid, "quality": i * 1000})
	}
	h.warm(tok1)

	sort := map[string]any{"column": metricCol("QUALITY", "AVG"), "order": "DESC"}
	filter := map[string]any{"search": tag}
	cols := []map[string]any{metricCol("QUALITY", "AVG")}

	page1 := decode[contentMetricsPagePayload](t, h.roundTrips(1, tok1, contentMetricsQuery, map[string]any{
		"columns": cols, "filter": filter, "sort": sort, "first": 2,
	}), "contentMetrics")
	require.Len(t, page1.Items, 2)
	require.True(t, page1.PageInfo.HasNextPage)
	require.False(t, page1.PageInfo.HasPreviousPage)

	page2 := decode[contentMetricsPagePayload](t, h.roundTrips(1, tok1, contentMetricsQuery, map[string]any{
		"columns": cols, "filter": filter, "sort": sort, "first": 2, "after": *page1.PageInfo.EndCursor,
	}), "contentMetrics")
	require.Len(t, page2.Items, 2)
	require.True(t, page2.PageInfo.HasPreviousPage)
	require.NotNil(t, page2.PageInfo.StartCursor)

	back := decode[contentMetricsPagePayload](t, h.roundTrips(1, tok1, contentMetricsQuery, map[string]any{
		"columns": cols, "filter": filter, "sort": sort, "last": 2, "before": *page2.PageInfo.StartCursor,
	}), "contentMetrics")
	require.Len(t, back.Items, 2)
	require.Equal(t, page1.Items[0].Content.ID, back.Items[0].Content.ID)
	require.Equal(t, page1.Items[1].Content.ID, back.Items[1].Content.ID)
	require.False(t, back.PageInfo.HasPreviousPage)
	require.True(t, back.PageInfo.HasNextPage)
}

func TestContentMetricsBadCustomFieldAndDuplicateFeeling(t *testing.T) {
	h := newHarness(t)
	u1, tok1 := h.user("cfbad1")
	_, tok2 := h.user("cfbad2")
	_, tok3 := h.user("cfbad3")
	tag := fmt.Sprintf("cfbad-%d", time.Now().UnixNano())

	cid := h.content(u1, tag)
	createPerspectiveWith(h, tok1, map[string]any{
		"contentID":    cid,
		"customFields": map[string]any{"clarity": "high"},
	})
	createPerspectiveWith(h, tok2, map[string]any{
		"contentID":    cid,
		"customFields": map[string]any{"clarity": 99999},
	})
	createPerspectiveWith(h, tok3, map[string]any{
		"contentID":    cid,
		"customFields": map[string]any{"clarity": 7000},
		"feelings": []map[string]any{
			{"emoji": "🔥", "intensity": 4000},
			{"emoji": "🔥", "intensity": 9000},
		},
	})
	h.warm(tok1)

	data := h.roundTrips(1, tok1, contentMetricsQuery, map[string]any{
		"columns": []map[string]any{
			metricCol("CLARITY", "AVG"),
			feelingCol("🔥", "AVG"),
		},
		"filter": map[string]any{"search": tag},
	})
	page := decode[contentMetricsPagePayload](t, data, "contentMetrics")
	require.Len(t, page.Items, 1)
	row := page.Items[0]
	require.Equal(t, 3, row.Contributors)

	// Only tok3's valid clarity=7000 counts.
	require.Equal(t, 1, row.Cells[0].N)
	requireFloatPtr(t, row.Cells[0].Value, 7000)

	// Duplicate emoji in tok3 counts once and takes MAX (9000).
	require.Equal(t, 1, row.Cells[1].N)
	requireFloatPtr(t, row.Cells[1].Value, 9000)

	t.Run("subnormal custom field number rounds safely", func(t *testing.T) {
		subTag := fmt.Sprintf("cfsub-%d", time.Now().UnixNano())
		subCID := h.content(u1, subTag)
		createPerspectiveWith(h, tok1, map[string]any{
			"contentID":    subCID,
			"customFields": map[string]any{"clarity": 7000},
		})
		pSubnormal := createPerspectiveWith(h, tok2, map[string]any{
			"contentID":    subCID,
			"customFields": map[string]any{"clarity": 1000},
		})
		subID, err := strconv.Atoi(pSubnormal.ID)
		require.NoError(t, err)
		require.NoError(t, h.db.Exec(
			`UPDATE perspectives SET custom_fields = '{"clarity": 1e-1000}'::jsonb WHERE id = ?`,
			subID,
		).Error)

		subData := h.roundTrips(1, tok1, contentMetricsQuery, map[string]any{
			"columns": []map[string]any{metricCol("CLARITY", "AVG")},
			"filter":  map[string]any{"search": subTag},
		})
		subPage := decode[contentMetricsPagePayload](t, subData, "contentMetrics")
		require.Len(t, subPage.Items, 1)
		subRow := subPage.Items[0]
		require.Equal(t, 2, subRow.Contributors)
		require.Equal(t, 2, subRow.Cells[0].N)
		requireFloatPtr(t, subRow.Cells[0].Value, 3500)
	})
}

func TestContentMetricsColumnRangesOneSidedAndCount(t *testing.T) {
	h := newHarness(t)
	u1, tok1 := h.user("cr1")
	_, tok2 := h.user("cr2")
	_, tok3 := h.user("cr3")
	tag := fmt.Sprintf("cr-%d", time.Now().UnixNano())

	cA := h.content(u1, tag+"-A") // QUALITY [3000] -> avg=3000, count=1
	cB := h.content(u1, tag+"-B") // QUALITY [5000, 7000] -> avg=6000, count=2
	cC := h.content(u1, tag+"-C") // QUALITY [8000, 9000, 10000] -> avg=9000, count=3
	cD := h.content(u1, tag+"-D") // AGREEMENT [8000] (no QUALITY -> avg=nil, count=0)

	createPerspectiveWith(h, tok1, map[string]any{"contentID": cA, "quality": 3000})
	createPerspectiveWith(h, tok1, map[string]any{"contentID": cB, "quality": 5000})
	createPerspectiveWith(h, tok2, map[string]any{"contentID": cB, "quality": 7000})
	createPerspectiveWith(h, tok1, map[string]any{"contentID": cC, "quality": 8000})
	createPerspectiveWith(h, tok2, map[string]any{"contentID": cC, "quality": 9000})
	createPerspectiveWith(h, tok3, map[string]any{"contentID": cC, "quality": 10000})
	createPerspectiveWith(h, tok1, map[string]any{"contentID": cD, "agreement": 8000})
	h.warm(tok1)

	runRange := func(col map[string]any, rng map[string]any) []string {
		vars := map[string]any{
			"columns":      []map[string]any{col},
			"filter":       map[string]any{"search": tag},
			"columnRanges": []map[string]any{rng},
			"sort":         map[string]any{"contentField": "NAME", "order": "ASC"},
		}
		data := h.roundTrips(1, tok1, contentMetricsQuery, vars)
		p := decode[contentMetricsPagePayload](t, data, "contentMetrics")
		ids := make([]string, len(p.Items))
		for i, it := range p.Items {
			ids[i] = it.Content.ID
		}
		return ids
	}

	avgCol := metricCol("QUALITY", "AVG")
	countCol := metricCol("QUALITY", "COUNT")

	// AVG min only (6000) -> B, C (missing cD excluded)
	require.Equal(t, []string{strconv.Itoa(cB), strconv.Itoa(cC)},
		runRange(avgCol, map[string]any{"column": avgCol, "min": 6000}))

	// AVG max only (6000) -> A, B (missing cD excluded)
	require.Equal(t, []string{strconv.Itoa(cA), strconv.Itoa(cB)},
		runRange(avgCol, map[string]any{"column": avgCol, "max": 6000}))

	// COUNT min only (2, raw unscaled) -> B, C
	require.Equal(t, []string{strconv.Itoa(cB), strconv.Itoa(cC)},
		runRange(countCol, map[string]any{"column": countCol, "min": 2}))

	// COUNT max only (1, raw unscaled) -> A (1), D (0)
	require.Equal(t, []string{strconv.Itoa(cA), strconv.Itoa(cD)},
		runRange(countCol, map[string]any{"column": countCol, "max": 1}))
}

func TestContentMetricsPrivateContentHidden(t *testing.T) {
	h := newHarness(t)
	_, tok1 := h.user("pch1")
	_, tok2 := h.user("pch2")
	tag := fmt.Sprintf("pch-%d", time.Now().UnixNano())

	privClaimID := createClaimForTest(h, tok1, tag+" secret private claim", "PRIVATE")
	pubClaimID := createClaimForTest(h, tok1, tag+" public claim", "PUBLIC")

	createPerspectiveWith(h, tok1, map[string]any{"contentID": privClaimID, "quality": 9000, "privacy": "PUBLIC"})
	createPerspectiveWith(h, tok1, map[string]any{"contentID": pubClaimID, "quality": 7000, "privacy": "PUBLIC"})

	h.warm(tok1)
	h.warm(tok2)

	vars := map[string]any{
		"columns": []map[string]any{metricCol("QUALITY", "AVG")},
		"filter":  map[string]any{"search": tag},
		"sort":    map[string]any{"contentField": "NAME", "order": "ASC"},
	}

	// Another user never sees the private claim.
	otherPage := decode[contentMetricsPagePayload](t, h.roundTrips(1, tok2, contentMetricsQuery, vars), "contentMetrics")
	require.Len(t, otherPage.Items, 1)
	require.Equal(t, pubClaimID, otherPage.Items[0].Content.ID)

	// Anonymous never sees the private claim.
	anonPage := decode[contentMetricsPagePayload](t, h.roundTrips(1, "", contentMetricsQuery, vars), "contentMetrics")
	require.Len(t, anonPage.Items, 1)
	require.Equal(t, pubClaimID, anonPage.Items[0].Content.ID)

	// Owner sees both.
	ownerPage := decode[contentMetricsPagePayload](t, h.roundTrips(1, tok1, contentMetricsQuery, vars), "contentMetrics")
	require.Len(t, ownerPage.Items, 2)
}

func TestPerspectivesMetricSortScopeAndMetricValues(t *testing.T) {
	h := newHarness(t)
	u1, tok1 := h.user("pm752a")
	_, tok2 := h.user("pm752b")
	tag := fmt.Sprintf("pm752-%d", time.Now().UnixNano())

	vidID := h.content(u1, tag+"-vid")
	claimIDStr := createClaimForTest(h, tok1, tag+" claim", "PUBLIC")
	claimID, err := strconv.Atoi(claimIDStr)
	require.NoError(t, err)

	p1Pub := createPerspectiveWith(h, tok1, map[string]any{
		"contentID":    vidID,
		"quality":      9000,
		"privacy":      "PUBLIC",
		"customFields": map[string]any{"clarity": 8500},
		"feelings":     []map[string]any{{"emoji": "🥰", "intensity": 7500}},
	})
	p1Priv := createPerspectiveWith(h, tok1, map[string]any{
		"contentID":    vidID,
		"quality":      4000,
		"privacy":      "PRIVATE",
		"customFields": map[string]any{"clarity": 3000},
	})
	p2Pub := createPerspectiveWith(h, tok2, map[string]any{
		"contentID": vidID,
		"quality":   9500,
		"privacy":   "PUBLIC",
	})
	p1Claim := createPerspectiveWith(h, tok1, map[string]any{
		"contentID":    claimID,
		"quality":      6000,
		"privacy":      "PUBLIC",
		"customFields": map[string]any{"clarity": "bad"},
	})

	h.warm(tok1)
	h.warm(tok2)

	metrics := []map[string]any{
		{"metric": "QUALITY"},
		{"metric": "CLARITY"},
		{"metric": "FEELING", "feeling": map[string]any{"emoji": "🥰"}},
	}

	// 1. Anonymous scope: MINE costs 0 round trips and returns empty items.
	anonData := h.roundTrips(0, "", perspectivesMetricsQuery, map[string]any{
		"filter":  map[string]any{"scope": "MINE", "search": tag},
		"metrics": metrics,
	})
	anonPage := decode[perspectivesMetricsPagePayload](t, anonData, "perspectives")
	require.Empty(t, anonPage.Items)
	require.Nil(t, anonPage.TotalCount)

	anonCountData := h.roundTrips(0, "", perspectivesMetricsQuery, map[string]any{
		"includeTotalCount": true,
		"filter":            map[string]any{"scope": "MINE", "search": tag},
		"metrics":           metrics,
	})
	anonCountPage := decode[perspectivesMetricsPagePayload](t, anonCountData, "perspectives")
	require.Empty(t, anonCountPage.Items)
	require.NotNil(t, anonCountPage.TotalCount)
	require.Equal(t, 0, *anonCountPage.TotalCount)

	// 2. scope: MINE with contentTypes, one-sided min metricRange, search, metricSort DESC across cursor.
	mineVars := map[string]any{
		"first": 1,
		"filter": map[string]any{
			"scope":        "MINE",
			"contentTypes": []string{"YOUTUBE_VIDEO"},
			"search":       tag,
			"metricRanges": []map[string]any{
				{"metric": map[string]any{"metric": "QUALITY"}, "min": 3500},
			},
		},
		"metricSort": map[string]any{
			"metric": map[string]any{"metric": "QUALITY"},
			"order":  "DESC",
		},
		"metrics": metrics,
	}

	// 3 SQL statements: perspectives list + users dataloader + content dataloader (0 SQL for metricValues).
	mineP1 := decode[perspectivesMetricsPagePayload](t, h.roundTrips(3, tok1, perspectivesMetricsQuery, mineVars), "perspectives")
	require.Len(t, mineP1.Items, 1)
	require.True(t, mineP1.PageInfo.HasNextPage)
	require.Equal(t, p1Pub.ID, mineP1.Items[0].ID)
	require.NotNil(t, mineP1.Items[0].User)
	require.Equal(t, strconv.Itoa(u1), mineP1.Items[0].User.ID)
	require.NotNil(t, mineP1.Items[0].Content)
	require.Equal(t, strconv.Itoa(vidID), mineP1.Items[0].Content.ID)
	require.Len(t, mineP1.Items[0].MetricValues, 3)
	requireFloatPtr(t, mineP1.Items[0].MetricValues[0], 9000)
	requireFloatPtr(t, mineP1.Items[0].MetricValues[1], 8500)
	requireFloatPtr(t, mineP1.Items[0].MetricValues[2], 7500)

	mineVars["after"] = *mineP1.PageInfo.EndCursor
	mineP2 := decode[perspectivesMetricsPagePayload](t, h.roundTrips(3, tok1, perspectivesMetricsQuery, mineVars), "perspectives")
	require.Len(t, mineP2.Items, 1)
	require.False(t, mineP2.PageInfo.HasNextPage)
	require.Equal(t, p1Priv.ID, mineP2.Items[0].ID)
	requireFloatPtr(t, mineP2.Items[0].MetricValues[0], 4000)
	requireFloatPtr(t, mineP2.Items[0].MetricValues[1], 3000)
	require.Nil(t, mineP2.Items[0].MetricValues[2])

	// 3. One-sided max metricRange on CLARITY excludes invalid "bad" and public 8500, returning only p1Priv (3000).
	maxPage := decode[perspectivesMetricsPagePayload](t, h.roundTrips(3, tok1, perspectivesMetricsQuery, map[string]any{
		"filter": map[string]any{
			"scope":  "MINE",
			"search": tag,
			"metricRanges": []map[string]any{
				{"metric": map[string]any{"metric": "CLARITY"}, "max": 5000},
			},
		},
		"metrics": metrics,
	}), "perspectives")
	require.Len(t, maxPage.Items, 1)
	require.Equal(t, p1Priv.ID, maxPage.Items[0].ID)

	// 4. scope: PUBLIC returns all public rows sorted by QUALITY DESC, excluding p1Priv,
	//    and bad custom field on p1Claim resolves to nil in metricValues.
	pubPage := decode[perspectivesMetricsPagePayload](t, h.roundTrips(3, tok1, perspectivesMetricsQuery, map[string]any{
		"filter":     map[string]any{"scope": "PUBLIC", "search": tag},
		"metricSort": map[string]any{"metric": map[string]any{"metric": "QUALITY"}, "order": "DESC"},
		"metrics":    metrics,
	}), "perspectives")
	require.Len(t, pubPage.Items, 3)
	require.Equal(t, p2Pub.ID, pubPage.Items[0].ID)
	require.Equal(t, p1Pub.ID, pubPage.Items[1].ID)
	require.Equal(t, p1Claim.ID, pubPage.Items[2].ID)
	requireFloatPtr(t, pubPage.Items[2].MetricValues[0], 6000)
	require.Nil(t, pubPage.Items[2].MetricValues[1])

	// 5. Omitted scope preserves RestrictToPublicOrOwner: u1 sees 4 (3 public + own private),
	//    u2 sees 3 (only public rows).
	omittedU1 := decode[perspectivesMetricsPagePayload](t, h.roundTrips(3, tok1, perspectivesMetricsQuery, map[string]any{
		"filter":  map[string]any{"search": tag},
		"metrics": metrics,
	}), "perspectives")
	require.Len(t, omittedU1.Items, 4)

	omittedU2 := decode[perspectivesMetricsPagePayload](t, h.roundTrips(3, tok2, perspectivesMetricsQuery, map[string]any{
		"filter":  map[string]any{"search": tag},
		"metrics": metrics,
	}), "perspectives")
	require.Len(t, omittedU2.Items, 3)
}

func intPtr(v int) *int { return &v }
