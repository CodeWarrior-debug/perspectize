/**
 * Route-level state for one Library list timing record. Kept apart from the recorder so the
 * recorder's interface does not change.
 *
 * Mounted: the Library route's load reruns on every URL change (filters, sort, paging and the
 * `?open=` strip all rewrite the search string, and the load reads it), and the component stays
 * mounted across those reruns. A load that runs while the list is mounted must not start a new
 * record: the mounted list is still the one that measures this page. The flag is set in the
 * component's init and cleared in its teardown; if the Library's initialisation throws, the
 * teardown never runs and the flag stays set for the rest of the session, which silences timing.
 * That is accepted for a flagged diagnostic.
 *
 * Landing: the landing page (`/`) begins a record only when its load actually does so. Its hop to
 * the Library then continues that record instead of starting over, so the record keeps the
 * prefetch's request and the Clerk wait. The landing load records whether it began one (a load
 * that skips its begin, because the list is mounted, clears the flag), and the landing page takes
 * that flag before its hop and sets the carry only when it is set. The carry is consumed by the
 * Library's next load.
 */
let mounted = false;
let landingBegan = false;
let carried = false;

export function setLibraryListMounted(value: boolean): void {
	mounted = value;
}

export function isLibraryListMounted(): boolean {
	return mounted;
}

/** Called by the landing load: true when it began a record, false when it skipped its begin. */
export function setLandingBegan(value: boolean): void {
	landingBegan = value;
}

/** True once per landing load that began a record: the landing hop takes the flag and clears it. */
export function takeLandingBegan(): boolean {
	const was = landingBegan;
	landingBegan = false;
	return was;
}

/** Called by the landing page immediately before its hop to the Library, and only when it began a record. */
export function carryLibraryLoadToLibrary(): void {
	carried = true;
}

/** True once per carry: the first Library load that asks gets it, and the carry is cleared. */
export function takeLibraryLoadCarry(): boolean {
	const was = carried;
	carried = false;
	return was;
}
