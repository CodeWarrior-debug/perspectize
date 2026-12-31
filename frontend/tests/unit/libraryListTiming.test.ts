import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GRAPHQL_ENDPOINT } from '#lib/queries/client.js';
import { tagUrl } from '#lib/queries/operationTag.js';
import { pushMeasurement } from '#lib/telemetry.js';
import {
	beginLibraryLoad,
	listKey,
	noteLibraryMounted,
	reportLibraryDrawn,
	timeListRequest,
} from '#lib/rum/libraryListTiming.js';

vi.mock('#lib/telemetry.js', () => ({ pushMeasurement: vi.fn(() => Promise.resolve()) }));

const MEASUREMENT_TYPE = 'library_list_timing';
const KEY = listKey(['ContentLibrary', { search: '' }]);
const LIST_URL = tagUrl(GRAPHQL_ENDPOINT, 'ListContent');

let now = 0;

/**
 * A list request started at the current fake time and settled at `endAt`. The clock is set
 * during `run`, so the end is read when the awaited promise resolves.
 */
function listRequest(key: string, source: 'prefetch' | 'component', endAt: number) {
	return timeListRequest(key, source, async () => {
		now = endAt;
		return 'rows';
	});
}

/** A list request whose settle time the test chooses, so it can finish after a mount. */
function controlledRequest(key: string, source: 'prefetch' | 'component') {
	let resolve: (value: string) => void = () => {};
	const promise = timeListRequest(
		key,
		source,
		() =>
			new Promise<string>((r) => {
				resolve = r;
			}),
	);
	return {
		promise,
		finish(at: number) {
			now = at;
			resolve('rows');
			return promise;
		},
	};
}

function resourceEntry(startTime: number, encodedBodySize: number, decodedBodySize: number, responseEnd = 100) {
	return { name: LIST_URL, startTime, responseEnd, encodedBodySize, decodedBodySize } as PerformanceResourceTiming;
}

function setResourceEntries(entries: PerformanceResourceTiming[]) {
	vi.spyOn(performance, 'getEntriesByType').mockReturnValue(entries);
}

/** The single measurement pushed so far, with its type checked. */
function sent(): { values: Record<string, number>; context: Record<string, string> } {
	expect(vi.mocked(pushMeasurement)).toHaveBeenCalledTimes(1);
	const [type, values, context] = vi.mocked(pushMeasurement).mock.calls[0];
	expect(type).toBe(MEASUREMENT_TYPE);
	return { values, context };
}

beforeEach(() => {
	now = 0;
	vi.spyOn(performance, 'now').mockImplementation(() => now);
	vi.mocked(pushMeasurement).mockClear();
	setResourceEntries([]);
});

afterEach(() => {
	vi.restoreAllMocks();
});

describe('listKey', () => {
	it('serialises the query key', () => {
		expect(listKey(['ContentLibrary', { search: 'x' }])).toBe('["ContentLibrary",{"search":"x"}]');
	});
});

describe('reportLibraryDrawn: timings', () => {
	it('reports a prefetch miss: request, render from mount, total', async () => {
		beginLibraryLoad(0);
		now = 10;
		await listRequest(KEY, 'prefetch', 110);
		now = 150;
		noteLibraryMounted();
		now = 190;
		reportLibraryDrawn({ key: KEY, view: 'cards', rows: 25 });
		const { values, context } = sent();
		expect(values).toEqual({ request_ms: 100, render_ms: 40, total_ms: 190, rows: 25 });
		expect(context).toEqual({ source: 'prefetch', cache: 'miss', view: 'cards' });
	});

	it('starts render at mount, never at request end, when the response arrives before the component exists', async () => {
		beginLibraryLoad(0);
		now = 10;
		await listRequest(KEY, 'prefetch', 110);
		now = 150;
		noteLibraryMounted();
		now = 190;
		reportLibraryDrawn({ key: KEY, view: 'cards', rows: 25 });
		expect(sent().values.render_ms).toBe(40);
	});

	it('starts render at request end when the request finishes after the mount', async () => {
		beginLibraryLoad(0);
		now = 10;
		const request = controlledRequest(KEY, 'component');
		now = 150;
		noteLibraryMounted();
		await request.finish(200);
		now = 260;
		reportLibraryDrawn({ key: KEY, view: 'grid', rows: 3 });
		const { values, context } = sent();
		expect(values).toEqual({ request_ms: 190, render_ms: 60, total_ms: 260, rows: 3 });
		expect(context).toEqual({ source: 'component', cache: 'miss', view: 'grid' });
	});

	it('reports a cache hit with no request_ms and render from mount', () => {
		beginLibraryLoad(0);
		now = 150;
		noteLibraryMounted();
		now = 190;
		reportLibraryDrawn({ key: KEY, view: 'cards', rows: 25 });
		const { values, context } = sent();
		expect(values).toEqual({ render_ms: 40, total_ms: 190, rows: 25 });
		expect(values).not.toHaveProperty('request_ms');
		expect(context).toEqual({ source: 'component', cache: 'hit', view: 'cards' });
	});

	it('reports a request still in flight at draw as a hit, with no request_ms', async () => {
		beginLibraryLoad(0);
		now = 10;
		const inFlight = controlledRequest(KEY, 'component');
		now = 150;
		noteLibraryMounted();
		now = 190;
		reportLibraryDrawn({ key: KEY, view: 'cards', rows: 25 });
		const { values, context } = sent();
		expect(values).toEqual({ render_ms: 40, total_ms: 190, rows: 25 });
		expect(context).toEqual({ source: 'component', cache: 'hit', view: 'cards' });
		await inFlight.finish(200);
	});

	it('clamps a negative span to 0 when the clocks cross, never NaN', async () => {
		beginLibraryLoad(0);
		now = 10;
		await listRequest(KEY, 'prefetch', 110);
		now = 300;
		noteLibraryMounted();
		now = 190;
		reportLibraryDrawn({ key: KEY, view: 'cards', rows: 1 });
		const { values } = sent();
		expect(values.render_ms).toBe(0);
		expect(Number.isNaN(values.render_ms)).toBe(false);
	});

	it('omits render_ms when no mount was noted for the load', async () => {
		beginLibraryLoad(0);
		now = 10;
		await listRequest(KEY, 'prefetch', 110);
		now = 190;
		reportLibraryDrawn({ key: KEY, view: 'cards', rows: 1 });
		expect(sent().values).toEqual({ request_ms: 100, total_ms: 190, rows: 1 });
	});

	it('keeps the first mount of a load', () => {
		beginLibraryLoad(0);
		now = 100;
		noteLibraryMounted();
		now = 500;
		noteLibraryMounted();
		now = 510;
		reportLibraryDrawn({ key: KEY, view: 'cards', rows: 1 });
		expect(sent().values.render_ms).toBe(410);
	});
});

describe('timeListRequest', () => {
	it('records only the first request per key', async () => {
		beginLibraryLoad(0);
		now = 10;
		await listRequest(KEY, 'prefetch', 110);
		now = 500;
		await listRequest(KEY, 'component', 600);
		now = 650;
		noteLibraryMounted();
		now = 700;
		reportLibraryDrawn({ key: KEY, view: 'cards', rows: 1 });
		const { values, context } = sent();
		expect(context.source).toBe('prefetch');
		expect(values.request_ms).toBe(100);
	});

	it('starts a fresh report with a pending prefetch even when the previous load already reported', async () => {
		beginLibraryLoad(0);
		now = 10;
		await listRequest(KEY, 'component', 20);
		reportLibraryDrawn({ key: KEY, view: 'grid', rows: 1 });
		vi.mocked(pushMeasurement).mockClear();

		now = 30;
		const pending = controlledRequest(KEY, 'prefetch');
		beginLibraryLoad(40);
		now = 50;
		noteLibraryMounted();
		await pending.finish(60);
		now = 70;
		reportLibraryDrawn({ key: KEY, view: 'grid', rows: 3 });
		expect(sent()).toEqual({
			context: { source: 'prefetch', cache: 'miss', view: 'grid' },
			// The load's clock starts with the request it adopted (30), not with its own begin (40).
			values: { request_ms: 30, render_ms: 10, total_ms: 40, rows: 3 },
		});

		vi.mocked(pushMeasurement).mockClear();
		beginLibraryLoad(80);
		now = 90;
		reportLibraryDrawn({ key: KEY, view: 'grid', rows: 3 });
		expect(sent().context.cache).toBe('hit');
	});

	it('an adopted request that began long before the load still leaves request_ms within total_ms', async () => {
		beginLibraryLoad(0);
		now = 0;
		const pending = controlledRequest(KEY, 'prefetch');
		beginLibraryLoad(90);
		noteLibraryMounted();
		await pending.finish(100);
		now = 110;
		reportLibraryDrawn({ key: KEY, view: 'grid', rows: 3 });
		const { values } = sent();
		expect(values.request_ms).toBe(100);
		expect(values.total_ms).toBe(110);
		expect(values.request_ms).toBeLessThanOrEqual(values.total_ms);
	});

	it('clears a failed prefetch adopted by a new load so its retry can be timed', async () => {
		beginLibraryLoad(0);
		let reject!: (reason: Error) => void;
		const pending = new Promise<string>((_resolve, fail) => {
			reject = fail;
		});
		const run = timeListRequest(KEY, 'prefetch', () => pending);
		beginLibraryLoad(10);
		reject(new Error('network down'));
		await expect(run).rejects.toThrow('network down');

		now = 20;
		await listRequest(KEY, 'component', 40);
		reportLibraryDrawn({ key: KEY, view: 'grid', rows: 1 });
		expect(sent().context).toEqual({ source: 'component', cache: 'miss', view: 'grid' });
		expect(sent().values.request_ms).toBe(20);
	});

	it('rethrows a failed run without recording it, and records a later success', async () => {
		beginLibraryLoad(0);
		now = 10;
		await expect(
			timeListRequest(KEY, 'prefetch', async () => {
				now = 50;
				throw new Error('network down');
			}),
		).rejects.toThrow('network down');
		now = 70;
		await listRequest(KEY, 'component', 120);
		now = 130;
		noteLibraryMounted();
		now = 140;
		reportLibraryDrawn({ key: KEY, view: 'cards', rows: 2 });
		const { values, context } = sent();
		expect(context).toEqual({ source: 'component', cache: 'miss', view: 'cards' });
		expect(values.request_ms).toBe(50);
	});

	it('runs untracked before any beginLibraryLoad, so nothing is reported', async () => {
		// A fresh module, so no record left by an earlier test exists: this exercises the "no record yet" branch.
		vi.resetModules();
		const timing = await import('#lib/rum/libraryListTiming.js');
		const telemetry = await import('#lib/telemetry.js');
		now = 10;
		await expect(timing.timeListRequest(KEY, 'prefetch', async () => 'rows')).resolves.toBe('rows');
		timing.reportLibraryDrawn({ key: KEY, view: 'cards', rows: 1 });
		expect(telemetry.pushMeasurement).not.toHaveBeenCalled();
	});
});

describe('reportLibraryDrawn: sizes', () => {
	it('adds encoded and decoded bytes from the list resource entry', async () => {
		beginLibraryLoad(0);
		now = 10;
		await listRequest(KEY, 'prefetch', 110);
		setResourceEntries([resourceEntry(10, 43000, 106000)]);
		now = 150;
		noteLibraryMounted();
		now = 190;
		reportLibraryDrawn({ key: KEY, view: 'cards', rows: 25 });
		expect(sent().values).toEqual({
			request_ms: 100,
			render_ms: 40,
			total_ms: 190,
			rows: 25,
			encoded_bytes: 43000,
			decoded_bytes: 106000,
		});
	});

	it('omits both sizes when the body sizes are 0 (withheld)', async () => {
		beginLibraryLoad(0);
		now = 10;
		await listRequest(KEY, 'prefetch', 110);
		setResourceEntries([resourceEntry(10, 0, 0)]);
		now = 190;
		reportLibraryDrawn({ key: KEY, view: 'cards', rows: 25 });
		expect(sent().values).toEqual({ request_ms: 100, total_ms: 190, rows: 25 });
	});

	it('omits both sizes when there is no resource entry', async () => {
		beginLibraryLoad(0);
		now = 10;
		await listRequest(KEY, 'prefetch', 110);
		now = 190;
		reportLibraryDrawn({ key: KEY, view: 'cards', rows: 25 });
		expect(sent().values).toEqual({ request_ms: 100, total_ms: 190, rows: 25 });
	});

	it('uses the sole matching entry within the recorded request window', async () => {
		beginLibraryLoad(0);
		now = 10;
		await listRequest(KEY, 'prefetch', 110);
		setResourceEntries([
			resourceEntry(5, 1, 1), // started before the request: ignored
			resourceEntry(12, 43000, 106000),
			resourceEntry(55, 8, 9, 120), // finished after the window
			resourceEntry(130, 5, 6, 155), // started after the window
			{
				name: 'http://other.example/x',
				startTime: 30,
				responseEnd: 90,
				encodedBodySize: 7,
				decodedBodySize: 7,
			} as PerformanceResourceTiming,
		]);
		now = 190;
		reportLibraryDrawn({ key: KEY, view: 'cards', rows: 25 });
		const { values } = sent();
		expect(values.encoded_bytes).toBe(43000);
		expect(values.decoded_bytes).toBe(106000);
	});

	it('omits sizes when multiple matching requests finished in the recorded window', async () => {
		beginLibraryLoad(0);
		now = 10;
		await listRequest(KEY, 'prefetch', 110);
		setResourceEntries([resourceEntry(12, 43000, 106000), resourceEntry(20, 500, 900)]);
		now = 190;
		reportLibraryDrawn({ key: KEY, view: 'grid', rows: 25 });
		expect(sent().values).toEqual({ request_ms: 100, total_ms: 190, rows: 25 });
	});

	it('does not look up sizes on a cache hit', () => {
		beginLibraryLoad(0);
		setResourceEntries([resourceEntry(0, 43000, 106000)]);
		now = 190;
		reportLibraryDrawn({ key: KEY, view: 'cards', rows: 25 });
		expect(sent().values).not.toHaveProperty('encoded_bytes');
	});

	it('omits sizes when performance.getEntriesByType is absent (jsdom)', async () => {
		const original = performance.getEntriesByType;
		Object.defineProperty(performance, 'getEntriesByType', { configurable: true, value: undefined });
		try {
			beginLibraryLoad(0);
			now = 10;
			await listRequest(KEY, 'prefetch', 110);
			now = 190;
			reportLibraryDrawn({ key: KEY, view: 'cards', rows: 25 });
			expect(sent().values).toEqual({ request_ms: 100, total_ms: 190, rows: 25 });
		} finally {
			Object.defineProperty(performance, 'getEntriesByType', { configurable: true, value: original });
		}
	});
});

describe('reportLibraryDrawn: once per load', () => {
	it('sends nothing for a second report in the same load, and one more after beginLibraryLoad', () => {
		beginLibraryLoad(0);
		now = 190;
		reportLibraryDrawn({ key: KEY, view: 'cards', rows: 25 });
		reportLibraryDrawn({ key: KEY, view: 'cards', rows: 25 });
		expect(vi.mocked(pushMeasurement)).toHaveBeenCalledTimes(1);

		beginLibraryLoad(200);
		now = 300;
		reportLibraryDrawn({ key: KEY, view: 'cards', rows: 25 });
		expect(vi.mocked(pushMeasurement)).toHaveBeenCalledTimes(2);
		expect(vi.mocked(pushMeasurement).mock.calls[1][1].total_ms).toBe(100);
	});

	it('sends nothing before any beginLibraryLoad', async () => {
		// A fresh module, so no record left by an earlier test exists: this exercises the "no record yet" branch.
		vi.resetModules();
		const timing = await import('#lib/rum/libraryListTiming.js');
		const telemetry = await import('#lib/telemetry.js');
		timing.reportLibraryDrawn({ key: KEY, view: 'cards', rows: 25 });
		expect(telemetry.pushMeasurement).not.toHaveBeenCalled();
	});
});

describe('reportLibraryDrawn: failure isolation', () => {
	it('does not throw when pushMeasurement rejects, and the rejection is handled', async () => {
		vi.mocked(pushMeasurement).mockImplementationOnce(() => Promise.reject(new Error('faro down')));
		beginLibraryLoad(0);
		now = 190;
		expect(() => reportLibraryDrawn({ key: KEY, view: 'cards', rows: 25 })).not.toThrow();
		expect(vi.mocked(pushMeasurement)).toHaveBeenCalledTimes(1);
		await new Promise((resolve) => setTimeout(resolve, 0));
	});

	it('does not throw when pushMeasurement throws synchronously', () => {
		vi.mocked(pushMeasurement).mockImplementationOnce(() => {
			throw new Error('faro down');
		});
		beginLibraryLoad(0);
		now = 190;
		expect(() => reportLibraryDrawn({ key: KEY, view: 'cards', rows: 25 })).not.toThrow();
		expect(vi.mocked(pushMeasurement)).toHaveBeenCalledTimes(1);
	});
});

describe('reportLibraryDrawn: size lookup with an endpoint that normalises', () => {
	afterEach(() => {
		vi.unstubAllEnvs();
		vi.resetModules();
	});

	it('finds the sizes when the endpoint has an uppercase host and an explicit default port', async () => {
		// graphql-request sends the URL after new URL(), so the resource entry carries the normal form.
		vi.stubEnv('VITE_GRAPHQL_URL', 'HTTPS://API.Perspectize.test:443/graphql');
		vi.resetModules();
		const timing = await import('#lib/rum/libraryListTiming.js');
		const telemetry = await import('#lib/telemetry.js');
		const key = timing.listKey(['ContentLibrary', { search: '' }]);
		setResourceEntries([
			{
				name: 'https://api.perspectize.test/graphql?op=ListContent',
				startTime: 10,
				responseEnd: 100,
				encodedBodySize: 43000,
				decodedBodySize: 106000,
			} as PerformanceResourceTiming,
		]);
		timing.beginLibraryLoad(0);
		now = 10;
		await timing.timeListRequest(key, 'prefetch', async () => {
			now = 110;
			return 'rows';
		});
		now = 190;
		timing.reportLibraryDrawn({ key, view: 'cards', rows: 25 });
		expect(vi.mocked(telemetry.pushMeasurement).mock.calls[0][1]).toMatchObject({
			encoded_bytes: 43000,
			decoded_bytes: 106000,
		});
	});
});
