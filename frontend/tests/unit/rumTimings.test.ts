/**
 * Tests for the build-time RUM timing setting.
 *
 * `__RUM_TIMING_LIBRARY_LIST__` is a Vite `define` constant. The `unit` project pins it
 * to `false` in vite.config.ts, overriding the value `extends` would inherit from the
 * shell and .env files. So with no stub the constant is `false` on every machine, and
 * code reading it does not throw. The build-time wiring is not tested here; Task 6's
 * off/on build check covers it.
 *
 * Stub mechanism: `vi.stubGlobal('__RUM_TIMING_LIBRARY_LIST__', true)` is the flip used
 * here. It is seen by code under test because Vitest exposes `define` entries as globals
 * (not inlined into the module), so stubbing the global is what the code reads. The
 * stub is undone in afterEach by `vi.unstubAllGlobals()`, restoring the define's value.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { parseRumTimings } from '#lib/utils/rumTimings.js';

const FARO = 'https://faro.example.test/collect';

// Stands in for a recorder module: a function that reads the build-time constant.
function libraryListTimingEnabled(): boolean {
	return __RUM_TIMING_LIBRARY_LIST__;
}

describe('parseRumTimings', () => {
	it.each([
		['unset', {}, false],
		['empty', { VITE_RUM_TIMINGS: '', VITE_FARO_URL: FARO }, false],
		['spaces only', { VITE_RUM_TIMINGS: '   ', VITE_FARO_URL: FARO }, false],
		['library-list with Faro', { VITE_RUM_TIMINGS: 'library-list', VITE_FARO_URL: FARO }, true],
		[
			'mixed case, padded, with an unknown name',
			{ VITE_RUM_TIMINGS: ' Library-List , other', VITE_FARO_URL: FARO },
			true,
		],
		['unknown name only', { VITE_RUM_TIMINGS: 'other', VITE_FARO_URL: FARO }, false],
		['duplicate names', { VITE_RUM_TIMINGS: 'library-list,library-list', VITE_FARO_URL: FARO }, true],
		['library-list without Faro', { VITE_RUM_TIMINGS: 'library-list' }, false],
		['library-list with blank Faro', { VITE_RUM_TIMINGS: 'library-list', VITE_FARO_URL: '  ' }, false],
	])('%s', (_label, env, expected) => {
		expect(parseRumTimings(env).libraryList).toBe(expected);
	});
});

describe('__RUM_TIMING_LIBRARY_LIST__ build constant', () => {
	afterEach(() => {
		vi.unstubAllGlobals();
	});

	it('defaults to false in the unit project, so reading it does not throw', () => {
		expect(typeof __RUM_TIMING_LIBRARY_LIST__).toBe('boolean');
		expect(libraryListTimingEnabled()).toBe(false);
	});

	it('is seen by code under test when stubbed to true', () => {
		vi.stubGlobal('__RUM_TIMING_LIBRARY_LIST__', true);
		expect(libraryListTimingEnabled()).toBe(true);
	});
});
