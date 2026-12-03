/**
 * The per-row plan cache behind the Plan columns. Pure (no runes, no grid): it fills the (viewer,
 * content id) entries of the shared QueryClient in batches and reports which rows changed.
 *
 * - Fill: `ensure(ids)` requests only ids with no entry or an invalidated one. Requests made in the same
 *   tick are coalesced into one flush, and a flush splits into chunks of MY_TODOS_BY_CONTENT_MAX_IDS.
 * - Write: results land with setQueryData inside notifyManager.batch, so one batch notifies once.
 * - Observe: ONE queryCache subscription. A success write reports its rows to `onChanged` (one call per
 *   batch); an invalidation queues a refetch for that row only.
 * - Race: a result is written only if its row was not invalidated while it was in flight.
 */
import { notifyManager, type QueryCacheNotifyEvent, type QueryClient } from '@tanstack/svelte-query';
import { queryKeys } from '../keys';
import { PLAN_COLUMN_IDS } from '#lib/utils/libraryColumns/columnsPlan.js';
import {
	MY_TODOS_BY_CONTENT_MAX_IDS,
	planEntryContentId,
	planGenerationOf,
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
	readonly #pending = new Set<number>();
	readonly #inFlight = new Set<number>();
	readonly #changed = new Set<number>();
	#fillScheduled = false;
	#changeScheduled = false;
	#disposed = false;
	readonly #unsubscribe: () => void;

	constructor(options: PlanTodoCacheOptions) {
		this.#options = options;
		this.#maxIds = options.maxIds ?? MY_TODOS_BY_CONTENT_MAX_IDS;
		options.queryClient.setQueryDefaults(queryKeys.myTodosByContent.all(), {
			staleTime: PLAN_TODOS_STALE_TIME_MS,
			gcTime: PLAN_TODOS_GC_TIME_MS,
		});
		this.#unsubscribe = options.queryClient.getQueryCache().subscribe((event) => this.#onCacheEvent(event));
	}

	/** The cached todos of a row, or undefined when the row has not been filled. */
	read(contentId: number): ListPlanTodo[] | undefined {
		return this.#options.queryClient.getQueryData<ListPlanTodo[]>(this.#key(contentId));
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
		this.#pending.clear();
		this.#changed.clear();
	}

	#key(contentId: number) {
		return queryKeys.myTodosByContent.entry(this.#options.viewerId, contentId);
	}

	#onCacheEvent(event: QueryCacheNotifyEvent): void {
		if (event.type !== 'updated' || this.#disposed) return;
		const contentId = planEntryContentId(event.query.queryKey, this.#options.viewerId);
		if (contentId === null) return;
		if (event.action.type === 'success') {
			this.#changed.add(contentId);
			this.#scheduleChanged();
		} else if (event.action.type === 'invalidate') {
			this.#pending.add(contentId);
			this.#scheduleFill();
		}
	}

	#genOf(contentId: number): number {
		return planGenerationOf(this.#options.queryClient, contentId);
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
		const ids = [...this.#pending];
		this.#pending.clear();
		for (let i = 0; i < ids.length; i += this.#maxIds) {
			void this.#fetchChunk(ids.slice(i, i + this.#maxIds));
		}
	}

	async #fetchChunk(chunk: number[]): Promise<void> {
		const started = new Map(chunk.map((id) => [id, this.#genOf(id)]));
		for (const id of chunk) this.#inFlight.add(id);
		try {
			const byId = await this.#options.fetchTodos(chunk);
			if (this.#disposed) return;
			const fresh = chunk.filter((id) => this.#genOf(id) === started.get(id));
			notifyManager.batch(() => {
				for (const id of fresh) {
					this.#options.queryClient.setQueryData(this.#key(id), byId.get(id) ?? []);
				}
			});
			// A row changed while its request was in flight: this answer is stale, so fetch it again.
			const superseded = chunk.filter((id) => !fresh.includes(id));
			for (const id of superseded) this.#pending.add(id);
			if (superseded.length > 0) this.#scheduleFill();
		} catch (error) {
			this.#options.onError?.(error);
		} finally {
			for (const id of chunk) this.#inFlight.delete(id);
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
