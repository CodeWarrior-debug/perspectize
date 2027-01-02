/**
 * `placeholderData` that holds the last page on screen while its successor loads, so a new sort,
 * measure or filter does not blank the grid. The page is dropped when anything in `same` differs
 * (viewer, scope, content item): rows from one of those must never stand in for another.
 */
export function keepPreviousWhen(same: Record<string, unknown>) {
	return <T>(previousData: T | undefined, previousQuery?: { queryKey: readonly unknown[] }): T | undefined => {
		const variables = previousQuery?.queryKey.at(-1) as (Record<string, unknown> & { filter?: object }) | undefined;
		if (!variables) return undefined;
		const flat: Record<string, unknown> = { ...variables, ...variables.filter };
		return Object.entries(same).every(([key, value]) => flat[key] === value) ? previousData : undefined;
	};
}
