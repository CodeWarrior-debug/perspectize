/**
 * Whether the Library list component is mounted.
 *
 * The Library's route load reruns on every URL change (filters, sort, paging and the `?open=`
 * strip all rewrite the search string, and the load reads it), and the component stays mounted
 * across those reruns. A load that runs while the list is mounted must not start a new timing
 * record: the mounted list is still the one that measures this page.
 */
let mounted = false;

export function setLibraryListMounted(value: boolean): void {
	mounted = value;
}

export function isLibraryListMounted(): boolean {
	return mounted;
}
