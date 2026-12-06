/**
 * Build-time switches for the RUM timing recorders (Faro events).
 *
 * Read by vite.config.ts, which is a Node context, so this file stays plain TypeScript:
 * no `$app`, `$env` or Svelte imports. A timing is compiled in only when its name is in
 * VITE_RUM_TIMINGS and a Faro endpoint is set. Recording needs Faro to send anything, so
 * a name without VITE_FARO_URL would only add dead code to the build.
 */

export interface RumTimings {
	/** The Library list load timing (`library_list_timing` event). */
	libraryList: boolean;
}

const LIBRARY_LIST = 'library-list';

export function parseRumTimings(env: Record<string, string | undefined>): RumTimings {
	// Names are comma-separated, trimmed and case-insensitive; unknown names are ignored.
	const names = (env.VITE_RUM_TIMINGS ?? '').split(',').map((name) => name.trim().toLowerCase());
	const faroUrl = (env.VITE_FARO_URL ?? '').trim();
	return {
		libraryList: names.includes(LIBRARY_LIST) && faroUrl !== '',
	};
}
