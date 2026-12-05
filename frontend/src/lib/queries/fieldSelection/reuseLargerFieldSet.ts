import { hashKey, type QueryClient, type QueryKey } from '@tanstack/svelte-query';
import { fieldSetCovers } from './buildTableQuery.js';

type FieldsSegment = Record<string, unknown> & { fields: string };

function fieldsSegment(queryKey: QueryKey): FieldsSegment | undefined {
	const last = queryKey[queryKey.length - 1];
	if (typeof last !== 'object' || last === null || Array.isArray(last)) return undefined;
	const fields = (last as Record<string, unknown>).fields;
	return typeof fields === 'string' ? (last as FieldsSegment) : undefined;
}

/** The key with `fields` taken out of its last segment, hashed: equal for the same list arguments. */
function argumentsHash(queryKey: QueryKey, segment: FieldsSegment): string {
	const rest = Object.fromEntries(Object.entries(segment).filter(([name]) => name !== 'fields'));
	return hashKey([...queryKey.slice(0, -1), rest]);
}

/**
 * A hash of `queryKey` that ignores its field set: equal for two keys of the same list (same sort,
 * filter, cursor and so on) that select different columns. A key with no `fields` hashes whole.
 */
export function listArgumentsHash(queryKey: QueryKey): string {
	const segment = fieldsSegment(queryKey);
	return segment ? argumentsHash(queryKey, segment) : hashKey(queryKey);
}

/**
 * A cached entry for the same list as `queryKey` (same key apart from `fields`: same sort, filter,
 * cursor and so on) whose field set covers the requested one, so its rows already carry every
 * field the request selects. For keys whose last segment is an object carrying `fields` (a
 * field-set key from buildTableQuery). Entries without data and invalidated entries are skipped;
 * of several, the most recently updated wins.
 *
 * Used as a query's initialData, so removing columns shows the loaded rows without a fetch.
 */
export function largerCachedEntry<T>(
	client: QueryClient,
	queryKey: QueryKey,
): { data: T; updatedAt: number } | undefined {
	const wanted = fieldsSegment(queryKey);
	if (!wanted) return undefined;
	const wantedArgs = argumentsHash(queryKey, wanted);
	const wantedHash = hashKey(queryKey);

	let best: { data: T; updatedAt: number } | undefined;
	for (const query of client.getQueryCache().findAll({ queryKey: queryKey.slice(0, -1) })) {
		if (query.queryKey.length !== queryKey.length || query.queryHash === wantedHash) continue;
		const segment = fieldsSegment(query.queryKey);
		if (!segment || argumentsHash(query.queryKey, segment) !== wantedArgs) continue;
		if (!fieldSetCovers(segment.fields, wanted.fields)) continue;
		const { data, dataUpdatedAt, isInvalidated } = query.state;
		if (data === undefined || isInvalidated) continue;
		if (!best || dataUpdatedAt > best.updatedAt) best = { data: data as T, updatedAt: dataUpdatedAt };
	}
	return best;
}
