/**
 * `__RUM_TIMING_LIBRARY_LIST__` in Vitest Browser Mode.
 *
 * vitest.config.browser.ts is its own config and does not merge vite.config.ts, so it
 * defines the constant itself (false). This proves the browser project has the define
 * (reading it does not throw) and that a stub is seen by code under test there.
 *
 * Run: pnpm run test:browser --browser.headless=true rumTimings
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

// Stands in for a recorder module: a function that reads the build-time constant.
function libraryListTimingEnabled(): boolean {
	return __RUM_TIMING_LIBRARY_LIST__;
}

describe('__RUM_TIMING_LIBRARY_LIST__ in browser mode', () => {
	afterEach(() => {
		vi.unstubAllGlobals();
	});

	it('is defined and false by default', () => {
		expect(typeof __RUM_TIMING_LIBRARY_LIST__).toBe('boolean');
		expect(libraryListTimingEnabled()).toBe(false);
	});

	it('is seen by code under test when stubbed to true', () => {
		vi.stubGlobal('__RUM_TIMING_LIBRARY_LIST__', true);
		expect(libraryListTimingEnabled()).toBe(true);
	});
});
