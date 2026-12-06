import { onDestroy } from 'svelte';
import { noteLibraryMounted, reportLibraryDrawn } from '#lib/rum/libraryListTiming.js';
import { setLibraryListMounted } from '#lib/rum/libraryListLoadState.js';

interface LibraryDrawnReportOptions {
	key: () => string;
	cardMode: () => boolean;
	rows: () => number;
	loading: () => boolean;
}

/**
 * Sends the Library list's timing once its rows are on screen. Call from the component's init,
 * behind `__RUM_TIMING_LIBRARY_LIST__`. Creating it also marks the list mounted for the route load.
 *
 * Cards: once the list is not loading and has rows, the report waits one animation frame so the
 * cards are in the DOM. Grid: AG Grid's first data render sets `gridFired`, and the report goes
 * out when the current query's rows are ready.
 *
 * `reportLibraryDrawn` dedupes, so a re-run of either effect after the report sends nothing.
 */
export function createLibraryDrawnReport(opts: LibraryDrawnReportOptions): { onFirstDataRendered: () => void } {
	noteLibraryMounted();
	setLibraryListMounted(true);
	onDestroy(() => setLibraryListMounted(false));

	let gridFired = $state(false);

	$effect(() => {
		// Read every reactive value before the frame is scheduled: an effect only tracks what it reads synchronously.
		const cards = opts.cardMode();
		const loading = opts.loading();
		const rows = opts.rows();
		const key = opts.key();
		if (!cards || loading || rows <= 0) return;
		const frame = requestAnimationFrame(() => {
			reportLibraryDrawn({ key, view: 'cards', rows });
		});
		return () => cancelAnimationFrame(frame);
	});

	$effect(() => {
		const fired = gridFired;
		const cards = opts.cardMode();
		const loading = opts.loading();
		const rows = opts.rows();
		const key = opts.key();
		if (!fired || cards || loading || rows <= 0) return;
		reportLibraryDrawn({ key, view: 'grid', rows });
	});

	return {
		onFirstDataRendered() {
			gridFired = true;
		},
	};
}
