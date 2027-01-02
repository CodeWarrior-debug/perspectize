/**
 * Prefetch on row hover: a row the pointer rests on for `delayMs` has its data fetched, so the
 * dialog it opens is usually ready on click. A pointer passing over a row fetches nothing.
 *
 * AG Grid reports a move between two cells of one row as an `out` then an `over`, so the timer is
 * not restarted by that pair: `out` only marks the row as left, and an `over` for the same row
 * before the delay ends takes it back. The prefetch fires only if the row is still hovered then.
 * Whether a later hover fetches again is the prefetch's business: a query prefetch inside its
 * staleTime makes no request.
 */
export function createRowHoverPrefetch(prefetch: (id: string) => void, delayMs = 300) {
	let pendingId: string | null = null;
	let left = false;
	let timer: ReturnType<typeof setTimeout> | null = null;

	function cancel() {
		if (timer !== null) clearTimeout(timer);
		timer = null;
		pendingId = null;
	}

	function over(id: string) {
		left = false;
		if (id === pendingId) return;
		cancel();
		pendingId = id;
		timer = setTimeout(() => {
			const hovered = !left;
			cancel();
			if (hovered) prefetch(id);
		}, delayMs);
	}

	function out() {
		left = true;
	}

	return { over, out };
}
