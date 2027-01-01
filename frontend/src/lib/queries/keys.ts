import type { UserTodosArgs } from './userTodos';

/**
 * Centralized query key factory for type-safe, hierarchical cache invalidation.
 */
export const queryKeys = {
	all: ['app'] as const,

	content: {
		all: () => [...queryKeys.all, 'content'] as const,
		lists: () => [...queryKeys.content.all(), 'list'] as const,
		list: (filters: {
			sortBy?: string;
			sortOrder?: string;
			sorts?: { field: string; order: string }[];
			search?: string;
			searchFields?: string[];
			first?: number;
			after?: string | null;
			filter?: Record<string, unknown>;
			mode?: string;
			/** The list query's field set (BuiltTableQuery.fieldSetKey). Never sent as a variable. */
			fields: string;
		}) => [...queryKeys.content.lists(), filters] as const,
		details: () => [...queryKeys.content.all(), 'detail'] as const,
		detail: (id: string) => [...queryKeys.content.details(), id] as const,
		// Distinct from `detail` (GET_CONTENT_AGGREGATES) — Compare.svelte's
		// content banner fetches different fields (GET_CONTENT) and must not
		// share a cache key, or whichever query populates the cache first wins
		// for the shared staleTime window and the other reads wrong fields.
		banner: (id: string) => [...queryKeys.content.details(), 'banner', id] as const,
		// Full ContentItem row (GET_CONTENT_DETAILS) for a details modal opened on an
		// item that isn't in the loaded Activity rows (e.g. via `?open=<id>`).
		row: (id: string) => [...queryKeys.content.details(), 'row', id] as const,
		// The pages filed under one WEBSITE (LIST_WEBSITE_PAGES), for its details view.
		websitePages: (websiteId: string) => [...queryKeys.content.details(), 'website-pages', websiteId] as const,
		// Viewer-scoped aggregates for one content (GET_CONTENT_AGGREGATES). A child of
		// `detail(id)`, so mutations that invalidate `detail(id)` still evict it. Keyed per
		// viewer: perspective counts and the import a row came from both resolve per viewer.
		aggregates: (id: string, viewerId: string | null) =>
			[...queryKeys.content.detail(id), 'aggregates', viewerId ?? 'anonymous'] as const,
		// ListComparableContent (ComparePicker.svelte) — a distinct shape/query
		// from `list` above (adds perspectiveCount, no pagination), keyed by
		// the debounced search term.
		comparePickers: () => [...queryKeys.content.lists(), 'compare-picker'] as const,
		comparePicker: (search: string) => [...queryKeys.content.comparePickers(), search] as const,
		// ListContentPicker (plan/ItemPicker.svelte): keyed by the debounced search
		// and the pressed type chips (ContentType enum values, sorted).
		itemPicker: (search: string, types: readonly string[]) =>
			[...queryKeys.content.lists(), 'item-picker', search, types] as const,
		// PreviewWebPage (the Add dialog's import preview): one entry per url. Deliberately not under
		// `lists()`, so a list invalidation after a create does not refetch the preview.
		webPagePreviews: () => [...queryKeys.content.all(), 'web-page-preview'] as const,
		webPagePreview: (url: string) => [...queryKeys.content.webPagePreviews(), url] as const,
		// The viewer's own claims (Declare page). Under lists() so any content-list
		// invalidation (create/update of a claim) also marks it stale.
		claimList: () => [...queryKeys.content.lists(), 'claims'] as const,
		// The Discover page's URL → library row map (useDiscoverLibrary). Under lists() so adding
		// content marks it stale; the string segment keeps it out of isLibraryListKey, so a new
		// row is never prepended to its narrower rows.
		discoverLibrary: () => [...queryKeys.content.lists(), 'discover-library'] as const,
		// How many rows one user added (useOwnedContentCount). Under lists() so adding
		// content marks it stale.
		ownedCounts: () => [...queryKeys.content.lists(), 'owned-count'] as const,
		ownedCount: (userId: number, username: string) => [...queryKeys.content.ownedCounts(), userId, username] as const,
		// The onboarding coach's small library read (OnboardingCoach.svelte). Under lists() so
		// adding content marks it stale.
		onboardingCoaches: () => [...queryKeys.content.lists(), 'onboarding-coach'] as const,
		onboardingCoach: (userId: number) => [...queryKeys.content.onboardingCoaches(), userId] as const,
	},

	// The signed-in user (ME). Top-level, not under `all`, so the key stays `['me', clerkUserId]`;
	// `all()` is the prefix that patches every viewer's ME entry at once.
	me: {
		all: () => ['me'] as const,
		current: (clerkUserId: string | null | undefined) => [...queryKeys.me.all(), clerkUserId] as const,
	},

	bible: {
		all: () => [...queryKeys.all, 'bible'] as const,
		passages: () => [...queryKeys.bible.all(), 'passage'] as const,
		passageText: (startVerseId: number, endVerseId: number) =>
			[...queryKeys.bible.passages(), startVerseId, endVerseId] as const,
		interlinears: () => [...queryKeys.bible.all(), 'interlinear'] as const,
		passageInterlinear: (startVerseId: number, endVerseId: number) =>
			[...queryKeys.bible.interlinears(), startVerseId, endVerseId] as const,
	},

	users: {
		all: () => [...queryKeys.all, 'users'] as const,
		lists: () => [...queryKeys.users.all(), 'list'] as const,
		list: () => [...queryKeys.users.lists()] as const,
		details: () => [...queryKeys.users.all(), 'detail'] as const,
		detail: (id: string) => [...queryKeys.users.details(), id] as const,
	},

	categories: {
		all: () => [...queryKeys.all, 'categories'] as const,
		searches: () => [...queryKeys.categories.all(), 'search'] as const,
		search: (query: string) => [...queryKeys.categories.searches(), query] as const,
	},

	perspectives: {
		all: () => [...queryKeys.all, 'perspectives'] as const,
		// Umbrella over EVERY perspective list, regardless of row shape. Safe for
		// invalidate/cancel/remove (a shape-agnostic "everything's stale"); never pass
		// this to setQueriesData/getQueriesData, since the three branches below cache
		// different response shapes and an optimistic patch built for one would
		// corrupt the others (see byUserLists' comment).
		lists: () => [...queryKeys.perspectives.all(), 'list'] as const,
		// ListPerspectivesByUserResponse -- PerspectiveItem rows, the same shape
		// createPerspective/updatePerspective return. The only branch that's safe to
		// optimistically patch with a PerspectiveItem.
		byUserLists: () => [...queryKeys.perspectives.lists(), 'byUser'] as const,
		listByUser: (userId: number) => [...queryKeys.perspectives.byUserLists(), { userId }] as const,
		// ListPerspectivesByContentResponse -- also PerspectiveItem rows.
		byContentLists: () => [...queryKeys.perspectives.lists(), 'byContent'] as const,
		listByContent: (contentId: number) => [...queryKeys.perspectives.byContentLists(), { contentId }] as const,
		byQueryLists: () => [...queryKeys.perspectives.lists(), 'byQuery'] as const,
		listByQuery: (filters: Record<string, unknown>) => [...queryKeys.perspectives.byQueryLists(), filters] as const,
		details: () => [...queryKeys.perspectives.all(), 'detail'] as const,
		detail: (id: string) => [...queryKeys.perspectives.details(), id] as const,
	},

	metrics: {
		all: () => [...queryKeys.all, 'metrics'] as const,
		lists: () => [...queryKeys.metrics.all(), 'list'] as const,
		list: (filters: Record<string, unknown>) => [...queryKeys.metrics.lists(), filters] as const,
	},

	// User todos ("Plan"). `list(filters)` takes the exact variables useUserTodos
	// sends plus the list's field set, so every variable and column set changes the
	// key. `lookup(args)` is the perspective-save lookup (full todo shape); it sits
	// under `lists()` so every list invalidation evicts it too. `todoLists(userId)`
	// is one owner's todo lists; `todoListsAll()` is the prefix over every owner.
	userTodos: {
		all: () => [...queryKeys.all, 'userTodos'] as const,
		lists: () => [...queryKeys.userTodos.all(), 'list'] as const,
		list: (
			filters: UserTodosArgs & {
				/** The list query's field set (BuiltTableQuery.fieldSetKey). Never sent as a variable. */
				fields: string;
			},
		) => [...queryKeys.userTodos.lists(), filters] as const,
		lookup: (args: UserTodosArgs) => [...queryKeys.userTodos.lists(), 'lookup', args] as const,
		details: () => [...queryKeys.userTodos.all(), 'detail'] as const,
		detail: (id: string) => [...queryKeys.userTodos.details(), id] as const,
		actions: () => [...queryKeys.userTodos.all(), 'actions'] as const,
		todoListsAll: () => [...queryKeys.userTodos.all(), 'todoLists'] as const,
		todoLists: (userId: number | null) => [...queryKeys.userTodos.todoListsAll(), { userId }] as const,
	},

	// Import staging. `detail(id)` is one import's sheet (job + every row);
	// `itemDetails(id)` is one row's lazily loaded description/chapters/tags.
	imports: {
		all: () => [...queryKeys.all, 'imports'] as const,
		lists: () => [...queryKeys.imports.all(), 'list'] as const,
		list: (includeClosed = false) => [...queryKeys.imports.lists(), { includeClosed }] as const,
		details: () => [...queryKeys.imports.all(), 'detail'] as const,
		detail: (id: string) => [...queryKeys.imports.details(), id] as const,
		itemDetails: (itemId: string) => [...queryKeys.imports.all(), 'item', itemId] as const,
	},

	messaging: {
		all: () => [...queryKeys.all, 'messaging'] as const,
		threads: {
			all: () => [...queryKeys.messaging.all(), 'threads'] as const,
			lists: () => [...queryKeys.messaging.threads.all(), 'list'] as const,
			list: () => [...queryKeys.messaging.threads.lists()] as const,
			details: () => [...queryKeys.messaging.threads.all(), 'detail'] as const,
			detail: (id: string) => [...queryKeys.messaging.threads.details(), id] as const,
		},
		messages: {
			all: () => [...queryKeys.messaging.all(), 'messages'] as const,
			lists: () => [...queryKeys.messaging.messages.all(), 'list'] as const,
			list: (threadId: string) => [...queryKeys.messaging.messages.lists(), { threadId }] as const,
		},
	},
} as const;
