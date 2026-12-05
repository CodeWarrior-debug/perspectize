/**
 * The per-row plan cache behind the Plan columns. Pure (no runes, no grid): it fills the (viewer,
 * content id) entries of the shared QueryClient in batches and reports which rows changed.
 *
 * - Fill: `ensure(ids)` requests only ids with no entry or an invalidated one. Requests made in the same
 *   tick are coalesced into one flush, and a flush splits into chunks of MY_TODOS_BY_CONTENT_MAX_IDS.
 * - Write: results land with setQueryData inside notifyManager.batch, so one batch notifies once.
 * - Observe: a success write reports its rows to `onChanged` (one call per batch). Displayed entries
 *   stay observed, and mutations queue a fresh fill for affected rows.
 * - Race: a result is written only if its row was not invalidated while it was in flight.
 */
import { notifyManager, QueryObserver, type QueryCacheNotifyEvent, type QueryClient } from '@tanstack/svelte-query';
import { queryKeys } from '../keys';
import { PLAN_COLUMN_IDS } from '#lib/utils/libraryColumns/columnsPlan.js';
import {
	MY_TODOS_BY_CONTENT_MAX_IDS,
	planEntryContentId,
	subscribeToPlanInvalidations,
	type ListPlanTodo,
} from './myTodosByContent';

/**
 * True when a plan column is in the grid's sort or filter model. Plan columns are display-only today
 * (unsortable, unfilterable), so this stays false until one of them gets a sort or filter; then a
 * fill must re-run the client sort and filter, or the rows would stay in their old order.
 */
export function planSortOrFilterActive(api: {
	getColumnState(): { colId: string; sort?: string | null }[];
	getFilterModel(): Record<string, unknown>;
}): boolean {
	const plan = new Set<string>(PLAN_COLUMN_IDS);
	const sorted = api.getColumnState().some((col) => plan.has(col.colId) && !!col.sort);
	const filtered = Object.keys(api.getFilterModel()).some((colId) => plan.has(colId));
	return sorted || filtered;
}

/** Entries are served from the cache until a todo mutation invalidates them. gcTime is kept >= staleTime. */
export const PLAN_TODOS_STALE_TIME_MS = 5 * 60_000;
export const PLAN_TODOS_GC_TIME_MS = 10 * 60_000;

/** Fetches the plan todos of the given rows. Rows with no todo are absent from the map. */
export type FetchPlanTodos = (contentIds: number[]) => Promise<Map<number, ListPlanTodo[]>>;

export interface PlanTodoCacheOptions {
	queryClient: QueryClient;
	viewerId: number;
	fetchTodos: FetchPlanTodos;
	/** Called once per batch with the rows whose entry was written. */
	onChanged: (contentIds: number[]) => void;
	onError?: (error: unknown) => void;
	/** Cap per request. Defaults to the backend's cap. */
	maxIds?: number;
}

export class PlanTodoCache {
	readonly #options: PlanTodoCacheOptions;
	readonly #maxIds: number;
	#displayed = new Set<number>();
	readonly #rowObservers = new Map<number, () => void>();
	readonly #pending = new Set<number>();
	readonly #inFlight = new Set<number>();
	readonly #changed = new Set<number>();
	#fillScheduled = false;
	#changeScheduled = false;
	#disposed = false;
	readonly #unsubscribe: () => void;
	readonly #unsubscribeInvalidations: () => void;

	constructor(options: PlanTodoCacheOptions) {
		this.#options = options;
		this.#maxIds = options.maxIds ?? MY_TODOS_BY_CONTENT_MAX_IDS;
		options.queryClient.setQueryDefaults(queryKeys.myTodosByContent.all(), {
			staleTime: PLAN_TODOS_STALE_TIME_MS,
			gcTime: PLAN_TODOS_GC_TIME_MS,
		});
		this.#unsubscribe = options.queryClient.getQueryCache().subscribe((event) => this.#onCacheEvent(event));
		this.#unsubscribeInvalidations = subscribeToPlanInvalidations(options.queryClient, (ids) => this.#invalidate(ids));
	}

	/** The cached todos of a row, or undefined when the row has not been filled. */
	read(contentId: number): ListPlanTodo[] | undefined {
		return this.#options.queryClient.getQueryData<ListPlanTodo[]>(this.#key(contentId));
	}

	/** Tracks the current Library rows so eviction and mutations can refill them. */
	setDisplayedRows(contentIds: readonly number[]): void {
		this.#displayed = new Set(contentIds);
		for (const [id, unsubscribe] of this.#rowObservers) {
			if (this.#displayed.has(id)) continue;
			unsubscribe();
			this.#rowObservers.delete(id);
		}
		for (const id of this.#displayed) {
			if (this.read(id) !== undefined) this.#observeRow(id);
		}
		this.ensure(contentIds);
	}

	/** Requests the rows that have no fresh entry. Cached rows are not requested again. */
	ensure(contentIds: readonly number[]): void {
		const cache = this.#options.queryClient.getQueryCache();
		let queued = false;
		for (const id of contentIds) {
			if (this.#pending.has(id) || this.#inFlight.has(id)) continue;
			const query = cache.find({ queryKey: this.#key(id), exact: true });
			if (query && query.state.data !== undefined && !query.state.isInvalidated) continue;
			this.#pending.add(id);
			queued = true;
		}
		if (queued) this.#scheduleFill();
	}

	dispose(): void {
		this.#disposed = true;
		this.#unsubscribe();
		this.#unsubscribeInvalidations();
		this.#displayed.clear();
		for (const unsubscribe of this.#rowObservers.values()) unsubscribe();
		this.#rowObservers.clear();
		this.#pending.clear();
		this.#changed.clear();
	}

	#key(contentId: number) {
		return queryKeys.myTodosByContent.entry(this.#options.viewerId, contentId);
	}

	#onCacheEvent(event: QueryCacheNotifyEvent): void {
		if (this.#disposed) return;
		const contentId = planEntryContentId(event.query.queryKey, this.#options.viewerId);
		if (contentId === null) return;
		if (event.type === 'updated' && event.action.type === 'success') {
			if (this.#displayed.has(contentId)) this.#observeRow(contentId);
			this.#changed.add(contentId);
			this.#scheduleChanged();
		} else if (event.type === 'removed') {
			this.#rowObservers.get(contentId)?.();
			this.#rowObservers.delete(contentId);
		}
	}

	#observeRow(contentId: number): void {
		if (this.#rowObservers.has(contentId)) return;
		// The batch loader owns requests; the observer only keeps the entry alive.
		const observer = new QueryObserver(this.#options.queryClient, { queryKey: this.#key(contentId), enabled: false });
		this.#rowObservers.set(
			contentId,
			observer.subscribe(() => {}),
		);
	}

	#invalidate(contentIds: ReadonlySet<number> | null): void {
		const { queryClient, viewerId } = this.#options;
		if (contentIds) {
			for (const id of contentIds) {
				if (this.#displayed.has(id) || this.#inFlight.has(id) || queryClient.getQueryState(this.#key(id))) {
					this.#pending.add(id);
				}
			}
		} else {
			for (const id of this.#displayed) this.#pending.add(id);
			for (const id of this.#inFlight) this.#pending.add(id);
			for (const query of queryClient.getQueryCache().findAll({ queryKey: queryKeys.myTodosByContent.all() })) {
				const id = planEntryContentId(query.queryKey, viewerId);
				if (id !== null) this.#pending.add(id);
			}
		}
		if (this.#pending.size > 0) this.#scheduleFill();
	}

	#scheduleFill(): void {
		if (this.#fillScheduled) return;
		this.#fillScheduled = true;
		queueMicrotask(() => {
			this.#fillScheduled = false;
			this.#flush();
		});
	}

	#flush(): void {
		if (this.#disposed || this.#pending.size === 0) return;
		const ids = [...this.#pending].filter((id) => !this.#inFlight.has(id));
		for (const id of ids) this.#pending.delete(id);
		for (let i = 0; i < ids.length; i += this.#maxIds) {
			void this.#fetchChunk(ids.slice(i, i + this.#maxIds));
		}
	}

	async #fetchChunk(chunk: number[]): Promise<void> {
		for (const id of chunk) this.#inFlight.add(id);
		try {
			const byId = await this.#options.fetchTodos(chunk);
			if (this.#disposed) return;
			// Mutations queue rows even while they are in flight. Never write the superseded result.
			const fresh = chunk.filter((id) => !this.#pending.has(id));
			notifyManager.batch(() => {
				for (const id of fresh) {
					this.#options.queryClient.setQueryData(this.#key(id), byId.get(id) ?? []);
				}
			});
		} catch (error) {
			this.#options.onError?.(error);
		} finally {
			for (const id of chunk) this.#inFlight.delete(id);
			// Only newer work can trigger another fill here; a failed request never queues itself.
			if (chunk.some((id) => this.#pending.has(id))) this.#scheduleFill();
		}
	}

	#scheduleChanged(): void {
		if (this.#changeScheduled) return;
		this.#changeScheduled = true;
		queueMicrotask(() => {
			this.#changeScheduled = false;
			if (this.#disposed || this.#changed.size === 0) return;
			const ids = [...this.#changed];
			this.#changed.clear();
			this.#options.onChanged(ids);
		});
	}
}
