import { gql } from 'graphql-request';

/** A Discover-page library row: enough to mark a result "In Library" and link to the row. */
export interface DiscoverLibraryItem {
	id: string;
	name: string;
	url: string | null;
}

export interface DiscoverLibraryResponse {
	content: { items: DiscoverLibraryItem[] };
}

/**
 * The library rows the Discover cards compare by URL. Capped at the API's max page size (100);
 * a larger library is only partly marked.
 */
export const DISCOVER_LIBRARY = gql`
	query DiscoverLibrary {
		content(first: 100, includeTotalCount: false) {
			items {
				id
				name
				url
			}
		}
	}
`;

/** A row's id and adder, for counting the rows one user added. */
export interface OwnedContentIdsItem {
	id: string;
	addedByUserID: string;
}

export interface OwnedContentIdsResponse {
	content: { items: OwnedContentIdsItem[] };
}

/**
 * Up to 100 rows whose adder's username contains `$username`. The server matches usernames by
 * substring, so the caller keeps only exact `addedByUserID` matches.
 */
export const OWNED_CONTENT_IDS = gql`
	query OwnedContentIds($username: String) {
		content(first: 100, filter: { addedByUsername: $username }, includeTotalCount: false) {
			items {
				id
				addedByUserID
			}
		}
	}
`;

/** An onboarding-coach row: the viewer's own rows, and the name of the one to review. */
export interface OnboardingCoachContentItem {
	id: string;
	name: string;
	addedByUserID: string;
}

export interface OnboardingCoachContentResponse {
	content: { items: OnboardingCoachContentItem[] };
}

/** The 50 most recently updated rows, for the onboarding coach's perspective step. */
export const ONBOARDING_COACH_CONTENT = gql`
	query OnboardingCoachContent {
		content(first: 50, sortBy: UPDATED_AT, sortOrder: DESC, includeTotalCount: false) {
			items {
				id
				name
				addedByUserID
			}
		}
	}
`;

// Compare page's "choose something to compare" picker: filters server-side to
// content with 2+ perspectives the viewer can read (minPerspectiveCount) and
// shows each row's visiblePerspectiveCount. A separate query from the Library list
// (see the cost comment on GET_CONTENT_AGGREGATES below) — capped at a modest
// `first` so the added per-row dataloader cost stays bounded to this one
// picker fetch, not every Activity grid page load.
export interface ComparePickerContentItem {
	id: string;
	name: string;
	contentType: string;
	channelTitle: string | null;
	url: string | null;
	// Perspectives the viewer can read (public + their own). perspectiveCount
	// also counts other people's private ones, so it can read higher than the
	// Compare page can show.
	visiblePerspectiveCount: number | null;
}

export interface ListComparableContentResponse {
	content: {
		items: ComparePickerContentItem[];
	};
}

export const LIST_COMPARABLE_CONTENT = gql`
	query ListComparableContent($first: Int = 40, $filter: ContentFilter) {
		content(first: $first, sortBy: UPDATED_AT, sortOrder: DESC, filter: $filter, includeTotalCount: false) {
			items {
				id
				name
				contentType
				channelTitle
				url
				visiblePerspectiveCount
			}
		}
	}
`;

export interface ContentPickerItem {
	id: string;
	name: string;
	contentType: string;
	channelTitle: string | null;
}

export interface ContentPickerResponse {
	content: {
		items: ContentPickerItem[];
	};
}

/** Search-as-you-type item picker (Plan's Add Todo dialog): just enough to show and choose a row. */
export const LIST_CONTENT_PICKER = gql`
	query ListContentPicker($first: Int = 20, $filter: ContentFilter) {
		content(first: $first, sortBy: UPDATED_AT, sortOrder: DESC, filter: $filter, includeTotalCount: false) {
			items {
				id
				name
				contentType
				channelTitle
			}
		}
	}
`;
