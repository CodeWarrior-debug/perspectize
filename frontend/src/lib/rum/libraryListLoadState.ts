/**
 * Route-level state for one Library list timing record. Kept apart from the recorder so the
 * recorder's interface does not change.
 *
 * Mounted: the Library route's load reruns on every URL change (filters, sort, paging and the
 * `?open=` strip all rewrite the search string, and the load reads it), and the component stays
 * mounted across those reruns. A load that runs while the list is mounted must not start a new
 * record: the mounted list is still the one that measures this page.
 *
 * Carry: the landing page (`/`) begins a record, then forwards to the Library with a `goto`. It
 * sets the carry just before that hop, so the Library's first load continues the landing record
 * (which holds the prefetch's request and the Clerk wait) instead of starting over. The carry is
 * consumed by that one load.
 */
let mounted = false;
let carried = false;

export function setLibraryListMounted(value: boolean): void {
	mounted = value;
}

export function isLibraryListMounted(): boolean {
	return mounted;
}

/** Called by the landing page immediately before its hop to the Library. */
export function carryLibraryLoadToLibrary(): void {
	carried = true;
}

/** True once per carry: the first Library load that asks gets it, and the carry is cleared. */
export function takeLibraryLoadCarry(): boolean {
	const was = carried;
	carried = false;
	return was;
}
