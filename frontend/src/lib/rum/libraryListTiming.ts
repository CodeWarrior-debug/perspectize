import type { QueryClient } from '@tanstack/svelte-query';
import { GRAPHQL_ENDPOINT } from '#lib/queries/client.js';
import { tagUrl } from '#lib/queries/operationTag.js';
import { pushMeasurement } from '#lib/telemetry.js';

/**
 * Timing for one Library page load: how long the list request took, how long the table took to
 * draw once both data and component were ready, and the response sizes. One Faro measurement is
 * sent per load.
 *
 * Callers sit behind a build-time constant, so this module must hold no side effects at import:
 * only constants and the load state below are created when it loads.
 */

/** The GraphQL operation the Library list sends. Its resource entries are matched by this tag. */
const LIBRARY_LIST_OPERATION = 'ListContent';

/** The Faro measurement type. Loki queries and the build check look for this exact name. */
const LIBRARY_LIST_MEASUREMENT = 'library_list_timing';

type Source = 'prefetch' | 'component';
type View = 'cards' | 'grid';

interface RequestRecord {
	source: Source;
	start: number;
	end?: number;
	isJoinable?: () => boolean;
}

interface LoadRecord {
	startedAt: number;
	mountedAt?: number;
	reported: boolean;
	/** One entry per query key. A key is claimed while its first request runs and kept once it succeeds. */
	requests: Map<string, RequestRecord>;
}

let load: LoadRecord | undefined;
const pendingRequests = new Map<string, RequestRecord>();

/** The string form of a query key, so the same key used by the prefetch and the list hook match. */
export function listKey(queryKey: readonly unknown[]): string {
	return JSON.stringify(queryKey);
}

/**
 * Start a fresh measurement, adopting any requests the new load can still join. The load's clock
 * starts with the earliest request it adopts, so `total_ms` always covers `request_ms`.
 */
export function beginLibraryLoad(startedAt: number): void {
	const requests = new Map<string, RequestRecord>();
	let began = startedAt;
	for (const [key, record] of pendingRequests) {
		if (record.isJoinable?.() === false) {
			pendingRequests.delete(key);
			continue;
		}
		requests.set(key, record);
		began = Math.min(began, record.start);
	}
	load = { startedAt: began, reported: false, requests };
}

/** Note when the Library component exists. The first call in a load wins. */
export function noteLibraryMounted(): void {
	if (!load || load.mountedAt !== undefined) return;
	load.mountedAt = performance.now();
}

/**
 * Whether the list fetch now running for `queryKey` in `client` is still one a new load can join.
 * Compared by identity (the fetch and its query), so a canceled or replaced query reads as gone
 * even while its transport has yet to settle. It never reads the query function's signal: that
 * would make TanStack cancel the fetch, and drop its response, when the last observer leaves, and
 * timing a request must not change what a flag-off build does with it.
 */
export function listFetchJoinable(client: QueryClient, queryKey: readonly unknown[]): () => boolean {
	const cache = client.getQueryCache();
	const query = cache.find({ queryKey, exact: true });
	const execution = query?.promise;
	return () =>
		query !== undefined &&
		execution !== undefined &&
		query.promise === execution &&
		query.state.fetchStatus !== 'idle' &&
		cache.get(query.queryHash) === query;
}

/**
 * Time one list request for `key`. Only the first successful request per key is recorded: a
 * refetch can be adopted by a new load while pending, and a concurrent duplicate runs untracked.
 * A failed request is not recorded, so a later success for the same key becomes the record.
 * Before any `beginLibraryLoad` the request runs untracked. `isJoinable` says whether the fetch is
 * still one a later load can join; a request that is no longer joinable is neither adopted nor
 * recorded.
 */
export async function timeListRequest<T>(
	key: string,
	source: Source,
	run: () => Promise<T>,
	isJoinable?: () => boolean,
): Promise<T> {
	const current = load;
	if (!current || isJoinable?.() === false) return run();
	const pending = pendingRequests.get(key);
	if (pending) {
		if (pending.isJoinable?.() !== false) return run();
		if (current.requests.get(key) === pending) current.requests.delete(key);
	}
	const record: RequestRecord = { source, start: performance.now(), isJoinable };
	const clearPending = () => {
		if (pendingRequests.get(key) === record) pendingRequests.delete(key);
	};
	const clearRecord = () => {
		if (load?.requests.get(key) === record) load.requests.delete(key);
	};
	pendingRequests.set(key, record);
	if (!current.requests.has(key)) current.requests.set(key, record);
	try {
		const result = await run();
		if (isJoinable?.() !== false) record.end = performance.now();
		else clearRecord();
		return result;
	} catch (err) {
		clearRecord();
		throw err;
	} finally {
		clearPending();
		delete record.isJoinable;
	}
}

/** Response sizes from the list's resource entries, for the cache miss this load used. */
interface TransferSizes {
	encodedBytes?: number;
	decodedBytes?: number;
}

/**
 * Sizes from a single list resource entry within the recorded request window. A size of 0
 * means the browser withheld it, so it is left out rather than reported as zero.
 */
function listTransferSizes(requestStart: number, requestEnd: number): TransferSizes {
	if (typeof performance === 'undefined' || typeof performance.getEntriesByType !== 'function') return {};
	// graphql-request sends the URL after new URL(), so compare against that normal form, which also
	// matches a relative endpoint once resolved against the page.
	const name = new URL(tagUrl(GRAPHQL_ENDPOINT, LIBRARY_LIST_OPERATION), location.href).href;
	let match: PerformanceResourceTiming | undefined;
	for (const entry of performance.getEntriesByType('resource') as PerformanceResourceTiming[]) {
		if (entry.name !== name || entry.startTime < requestStart || entry.responseEnd > requestEnd) continue;
		if (match) return {};
		match = entry;
	}
	if (!match) return {};
	return {
		encodedBytes: match.encodedBodySize > 0 ? match.encodedBodySize : undefined,
		decodedBytes: match.decodedBodySize > 0 ? match.decodedBodySize : undefined,
	};
}

interface LibraryListTimingInput {
	startedAt: number;
	drawnAt: number;
	/** Undefined when no mount was noted for the load; render_ms is then omitted. */
	mountedAt?: number;
	view: View;
	rows: number;
	/** Undefined for a cache hit: no list request finished in this load. */
	request?: { source: Source; start: number; end: number };
	sizes?: TransferSizes;
}

/** Milliseconds from `from` to `to`, clamped at 0. Undefined when either clock value is not finite. */
function span(from: number, to: number): number | undefined {
	const ms = to - from;
	if (!Number.isFinite(ms)) return undefined;
	return Math.max(0, ms);
}

/**
 * The measurement values and context for one load. Pure, so the timing rules can be tested
 * without a clock or Faro.
 *
 * - render starts at the later of request end and mount (a cache hit has no request end).
 * - a cache hit carries source `component`, the consumer that drew from the cache.
 */
function buildLibraryListEvent(input: LibraryListTimingInput): {
	values: Record<string, number>;
	context: Record<string, string>;
} {
	const values: Record<string, number> = {};
	const put = (key: string, value: number | undefined) => {
		if (value !== undefined) values[key] = value;
	};

	const { request } = input;
	put('request_ms', request ? span(request.start, request.end) : undefined);

	const readyAt =
		input.mountedAt === undefined ? undefined : request ? Math.max(request.end, input.mountedAt) : input.mountedAt;
	put('render_ms', readyAt === undefined ? undefined : span(readyAt, input.drawnAt));
	put('total_ms', span(input.startedAt, input.drawnAt));
	put('rows', Number.isFinite(input.rows) ? input.rows : undefined);

	const sizes = input.sizes ?? {};
	// listTransferSizes has already left out a size of 0, so no second check is needed here.
	put('encoded_bytes', sizes.encodedBytes);
	put('decoded_bytes', sizes.decodedBytes);

	return {
		values,
		context: {
			source: request ? request.source : 'component',
			cache: request ? 'miss' : 'hit',
			view: input.view,
		},
	};
}

/**
 * Send this load's measurement once the list has drawn. Later calls in the same load send nothing.
 * Never throws: telemetry must not affect the page.
 */
export function reportLibraryDrawn(args: { key: string; view: View; rows: number }): void {
	const current = load;
	if (!current || current.reported) return;
	current.reported = true;
	try {
		const drawnAt = performance.now();
		const record = current.requests.get(args.key);
		// A request still in flight at draw time counts as no request: it has no end to time from.
		const request =
			record && record.end !== undefined ? { source: record.source, start: record.start, end: record.end } : undefined;
		const { values, context } = buildLibraryListEvent({
			startedAt: current.startedAt,
			drawnAt,
			mountedAt: current.mountedAt,
			view: args.view,
			rows: args.rows,
			request,
			sizes: request ? listTransferSizes(request.start, request.end) : undefined,
		});
		void Promise.resolve(pushMeasurement(LIBRARY_LIST_MEASUREMENT, values, context)).catch(() => {});
	} catch {
		// Telemetry is best-effort: a failure here has no caller to act on it.
	}
}
