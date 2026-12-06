import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

const initializeFaro = vi.fn();
const getWebInstrumentations = vi.fn((_opts?: unknown) => [{ name: 'web-instr' }]);
const faroPushMeasurement = vi.fn();
const TracingInstrumentation = vi.fn(function (this: { options: unknown }, options: unknown) {
	this.options = options;
});

vi.mock('@grafana/faro-web-sdk', () => ({
	initializeFaro,
	getWebInstrumentations,
	faro: { api: { pushMeasurement: faroPushMeasurement } },
}));
vi.mock('@grafana/faro-web-tracing', () => ({ TracingInstrumentation }));

const FARO_URL = 'https://faro-collector-prod-us-east-0.grafana.net/collect/abc123';
const GRAPHQL_URL = 'https://api.perspectize.com/graphql';

async function loadTelemetry() {
	vi.resetModules();
	return import('#lib/telemetry.js');
}

type FaroConfig = {
	url: string;
	app: { name: string; version: string; environment: string };
	instrumentations: unknown[];
	beforeSend: (item: unknown) => unknown;
	sessionTracking: { session: { attributes: Record<string, string> } };
};

function faroConfig(): FaroConfig {
	expect(initializeFaro).toHaveBeenCalledTimes(1);
	return initializeFaro.mock.calls[0][0] as FaroConfig;
}

function propagateUrls(): RegExp[] {
	expect(TracingInstrumentation).toHaveBeenCalledTimes(1);
	const opts = TracingInstrumentation.mock.calls[0][0] as {
		instrumentationOptions: { propagateTraceHeaderCorsUrls: RegExp[] };
	};
	return opts.instrumentationOptions.propagateTraceHeaderCorsUrls;
}

beforeEach(() => {
	initializeFaro.mockReset();
	getWebInstrumentations.mockClear();
	TracingInstrumentation.mockClear();
	vi.stubEnv('VITE_GRAPHQL_URL', GRAPHQL_URL);
});

afterEach(() => {
	vi.unstubAllEnvs();
	vi.restoreAllMocks();
});

describe('initTelemetry', () => {
	it('is a no-op when VITE_FARO_URL is empty', async () => {
		vi.stubEnv('VITE_FARO_URL', '');
		const { initTelemetry } = await loadTelemetry();
		await initTelemetry();
		expect(initializeFaro).not.toHaveBeenCalled();
		expect(TracingInstrumentation).not.toHaveBeenCalled();
	});

	it('passes the collector url and app name/version/environment', async () => {
		vi.stubEnv('VITE_FARO_URL', FARO_URL);
		vi.stubEnv('VITE_APP_ENV', 'production');
		const { initTelemetry } = await loadTelemetry();
		const { APP_VERSION } = await import('#lib/buildInfo.js');
		await initTelemetry();
		const cfg = faroConfig();
		expect(cfg.url).toBe(FARO_URL);
		expect(cfg.app).toEqual({ name: 'perspectize-web', version: APP_VERSION, environment: 'production' });
	});

	it('falls back to the Vite mode when VITE_APP_ENV is unset', async () => {
		vi.stubEnv('VITE_FARO_URL', FARO_URL);
		vi.stubEnv('VITE_APP_ENV', '');
		const { initTelemetry } = await loadTelemetry();
		await initTelemetry();
		expect(faroConfig().app.environment).toBe(import.meta.env.MODE);
	});

	it('uses web instrumentations without console capture, plus tracing', async () => {
		vi.stubEnv('VITE_FARO_URL', FARO_URL);
		const { initTelemetry } = await loadTelemetry();
		await initTelemetry();
		expect(getWebInstrumentations).toHaveBeenCalledWith({ captureConsole: false });
		const instrumentations = faroConfig().instrumentations;
		expect(instrumentations).toContainEqual({ name: 'web-instr' });
		expect(instrumentations.some((i) => i instanceof TracingInstrumentation)).toBe(true);
	});

	it('tags the session with platform and git sha', async () => {
		vi.stubEnv('VITE_FARO_URL', FARO_URL);
		const { initTelemetry } = await loadTelemetry();
		const { GIT_SHA } = await import('#lib/buildInfo.js');
		await initTelemetry();
		expect(faroConfig().sessionTracking.session.attributes).toEqual({ platform: 'web', git_sha: GIT_SHA });
	});

	it('propagates trace headers only to the GraphQL origin', async () => {
		vi.stubEnv('VITE_FARO_URL', FARO_URL);
		const { initTelemetry } = await loadTelemetry();
		await initTelemetry();
		const urls = propagateUrls();
		expect(urls).toHaveLength(1);
		const [re] = urls;
		expect(re).toBeInstanceOf(RegExp);
		expect(re.test('https://api.perspectize.com/graphql')).toBe(true);
		expect(re.test('https://api.perspectize.com')).toBe(true);
		expect(re.test('https://api.clerk.com/v1/client')).toBe(false);
		expect(re.test('https://www.googleapis.com/youtube/v3/videos')).toBe(false);
		expect(re.test('https://api.perspectize.com.evil.io/graphql')).toBe(false);
		expect(re.test('https://apiXperspectize.com/graphql')).toBe(false);
		expect(re.test('https://evil.io/?u=https://api.perspectize.com/graphql')).toBe(false);
	});

	it('beforeSend strips query strings and hashes from urls', async () => {
		vi.stubEnv('VITE_FARO_URL', FARO_URL);
		const { initTelemetry } = await loadTelemetry();
		await initTelemetry();
		const { beforeSend } = faroConfig();
		const out = beforeSend({
			type: 'measurement',
			payload: {
				type: 'web-vitals',
				context: { page_url: 'https://perspectize.com/share?token=secret#x' },
			},
			meta: {
				page: { id: 'p1', url: 'https://perspectize.com/discover?q=private+search#top' },
			},
		}) as {
			payload: { context: { page_url: string } };
			meta: { page: { id: string; url: string } };
		};
		expect(out.meta.page.url).toBe('https://perspectize.com/discover');
		expect(out.meta.page.id).toBe('p1');
		expect(out.payload.context.page_url).toBe('https://perspectize.com/share');
	});

	it('beforeSend strips query strings from OTLP span url attributes', async () => {
		vi.stubEnv('VITE_FARO_URL', FARO_URL);
		const { initTelemetry } = await loadTelemetry();
		await initTelemetry();
		const { beforeSend } = faroConfig();
		const out = beforeSend({
			type: 'trace',
			payload: {
				resourceSpans: [
					{
						scopeSpans: [
							{
								spans: [
									{
										attributes: [
											{ key: 'http.url', value: { stringValue: 'https://api.perspectize.com/graphql?x=1' } },
											{ key: 'http.method', value: { stringValue: 'POST' } },
										],
									},
								],
							},
						],
					},
				],
			},
			meta: {},
		}) as {
			payload: {
				resourceSpans: {
					scopeSpans: { spans: { attributes: { key: string; value: { stringValue: string } }[] }[] }[];
				}[];
			};
		};
		const attrs = out.payload.resourceSpans[0].scopeSpans[0].spans[0].attributes;
		expect(attrs[0].value.stringValue).toBe('https://api.perspectize.com/graphql');
		expect(attrs[1].value.stringValue).toBe('POST');
	});

	it('initializes only once when called twice', async () => {
		vi.stubEnv('VITE_FARO_URL', FARO_URL);
		const { initTelemetry } = await loadTelemetry();
		await Promise.all([initTelemetry(), initTelemetry()]);
		await initTelemetry();
		expect(initializeFaro).toHaveBeenCalledTimes(1);
	});

	it('swallows an initialization error', async () => {
		vi.stubEnv('VITE_FARO_URL', FARO_URL);
		initializeFaro.mockImplementation(() => {
			throw new Error('boom');
		});
		const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
		const { initTelemetry } = await loadTelemetry();
		await expect(initTelemetry()).resolves.toBeUndefined();
		expect(warn).toHaveBeenCalled();
	});
});

describe('scrubUrl', () => {
	it('keeps only the op tag on a GraphQL endpoint URL', async () => {
		const { scrubUrl } = await loadTelemetry();
		expect(scrubUrl('https://api.perspectize.com/graphql?op=ListContent&token=x')).toBe(
			'https://api.perspectize.com/graphql?op=ListContent',
		);
	});

	it('strips a GraphQL endpoint URL with no op tag', async () => {
		const { scrubUrl } = await loadTelemetry();
		expect(scrubUrl('https://api.perspectize.com/graphql?x=1')).toBe('https://api.perspectize.com/graphql');
	});

	it('strips an op value that does not match the operation name pattern', async () => {
		const { scrubUrl } = await loadTelemetry();
		expect(scrubUrl('https://api.perspectize.com/graphql?op=a-b')).toBe('https://api.perspectize.com/graphql');
	});

	it('strips the op tag from a page URL that is not the GraphQL endpoint', async () => {
		const { scrubUrl } = await loadTelemetry();
		expect(scrubUrl('https://app.example/page?op=ListContent')).toBe('https://app.example/page');
	});

	it('keeps the op tag on a relative OTLP http.target and drops the hash', async () => {
		const { scrubUrl } = await loadTelemetry();
		expect(scrubUrl('/graphql?op=ListContent#frag')).toBe('/graphql?op=ListContent');
	});

	it('uses the real GraphQL endpoint path when no endpoint is passed', async () => {
		const { scrubUrl } = await loadTelemetry();
		expect(scrubUrl('https://api.perspectize.com/graphql?op=ListContent')).toBe(
			'https://api.perspectize.com/graphql?op=ListContent',
		);
	});

	it('does not keep the tag when the path only shares a suffix with the endpoint', async () => {
		const { scrubUrl } = await loadTelemetry();
		expect(scrubUrl('https://app.example/mygraphql?op=ListContent')).toBe('https://app.example/mygraphql');
	});

	// The privacy boundary: only a valid op name on the endpoint survives, and nothing else is copied.
	it.each([
		[
			'a percent-encoded value that decodes to a non-name',
			'https://api.perspectize.com/graphql?op=Foo%26x%3D1',
			undefined,
			'https://api.perspectize.com/graphql',
		],
		[
			'a duplicate op where the first value is a valid name: only that name',
			'https://api.perspectize.com/graphql?op=ListContent&op=Other',
			undefined,
			'https://api.perspectize.com/graphql?op=ListContent',
		],
		[
			'a duplicate op where the first value is invalid: no tag at all',
			'https://api.perspectize.com/graphql?op=a-b&op=ListContent',
			undefined,
			'https://api.perspectize.com/graphql',
		],
		[
			'a hash before the query: the query is inside the fragment',
			'https://api.perspectize.com/graphql#x?op=ListContent',
			undefined,
			'https://api.perspectize.com/graphql',
		],
		[
			'a fragment after a valid tag on an absolute URL: tag kept, fragment dropped',
			'https://api.perspectize.com/graphql?op=ListContent#frag',
			undefined,
			'https://api.perspectize.com/graphql?op=ListContent',
		],
		[
			'an explicit endpoint that matches: tag kept',
			'https://other.example/gql?op=ListContent&token=x',
			'https://other.example/gql',
			'https://other.example/gql?op=ListContent',
		],
		[
			'an explicit endpoint the URL does not match: tag stripped',
			'https://api.perspectize.com/graphql?op=ListContent',
			'https://other.example/gql',
			'https://api.perspectize.com/graphql',
		],
	])('%s', async (_name, input, endpoint, expected) => {
		const { scrubUrl } = await loadTelemetry();
		expect(scrubUrl(input, endpoint)).toBe(expected);
	});
});

describe('scrubItem keeps the operation tag', () => {
	it('keeps the tag on a faro.performance.resource name', async () => {
		vi.stubEnv('VITE_FARO_URL', FARO_URL);
		const { initTelemetry } = await loadTelemetry();
		await initTelemetry();
		const { beforeSend } = faroConfig();
		const out = beforeSend({
			type: 'faro.performance.resource',
			payload: { name: 'https://api.perspectize.com/graphql?op=ListContent' },
			meta: {},
		}) as { payload: { name: string } };
		expect(out.payload.name).toBe('https://api.perspectize.com/graphql?op=ListContent');
	});

	it.each(['/library', '/proxy/graphql'])('strips the query and hash from the page URL %s', async (path) => {
		vi.stubEnv('VITE_FARO_URL', FARO_URL);
		const { initTelemetry } = await loadTelemetry();
		await initTelemetry();
		const { beforeSend } = faroConfig();
		const out = beforeSend({
			type: 'measurement',
			payload: {},
			meta: { page: { url: `https://perspectize.com${path}?op=ListContent#fragment` } },
		}) as { meta: { page: { url: string } } };
		expect(out.meta.page.url).toBe(`https://perspectize.com${path}`);
	});

	it('keeps the tag on an OTLP http.url attribute', async () => {
		vi.stubEnv('VITE_FARO_URL', FARO_URL);
		const { initTelemetry } = await loadTelemetry();
		await initTelemetry();
		const { beforeSend } = faroConfig();
		const out = beforeSend({
			type: 'trace',
			payload: {
				resourceSpans: [
					{
						scopeSpans: [
							{
								spans: [
									{
										attributes: [
											{
												key: 'http.url',
												value: { stringValue: 'https://api.perspectize.com/graphql?op=ListContent&x=1' },
											},
										],
									},
								],
							},
						],
					},
				],
			},
			meta: {},
		}) as {
			payload: { resourceSpans: { scopeSpans: { spans: { attributes: { value: { stringValue: string } }[] }[] }[] }[] };
		};
		const attr = out.payload.resourceSpans[0].scopeSpans[0].spans[0].attributes[0];
		expect(attr.value.stringValue).toBe('https://api.perspectize.com/graphql?op=ListContent');
	});
});

describe('pushMeasurement', () => {
	const MEASUREMENT = { type: 'library_list_timing', values: { rows: 25, total_ms: 190 } };
	const CONTEXT = { source: 'prefetch', cache: 'miss', view: 'cards' };

	beforeEach(() => {
		faroPushMeasurement.mockReset();
	});

	it('resolves and sends nothing when Faro is not configured', async () => {
		vi.stubEnv('VITE_FARO_URL', '');
		const { pushMeasurement } = await loadTelemetry();
		await expect(pushMeasurement(MEASUREMENT.type, MEASUREMENT.values, CONTEXT)).resolves.toBeUndefined();
		expect(initializeFaro).not.toHaveBeenCalled();
		expect(faroPushMeasurement).not.toHaveBeenCalled();
	});

	it('pushes the measurement with its context once Faro is initialised', async () => {
		vi.stubEnv('VITE_FARO_URL', FARO_URL);
		const { pushMeasurement } = await loadTelemetry();
		await pushMeasurement(MEASUREMENT.type, MEASUREMENT.values, CONTEXT);
		expect(faroPushMeasurement).toHaveBeenCalledTimes(1);
		expect(faroPushMeasurement).toHaveBeenCalledWith(
			{ type: MEASUREMENT.type, values: MEASUREMENT.values },
			{ context: CONTEXT, skipDedupe: true },
		);
	});

	it('resolves when the Faro push throws', async () => {
		vi.stubEnv('VITE_FARO_URL', FARO_URL);
		faroPushMeasurement.mockImplementation(() => {
			throw new Error('push failed');
		});
		const { pushMeasurement } = await loadTelemetry();
		await expect(pushMeasurement(MEASUREMENT.type, MEASUREMENT.values, CONTEXT)).resolves.toBeUndefined();
	});

	it('sends nothing when Faro initialisation throws', async () => {
		vi.stubEnv('VITE_FARO_URL', FARO_URL);
		vi.spyOn(console, 'warn').mockImplementation(() => {});
		initializeFaro.mockImplementation(() => {
			throw new Error('init failed');
		});
		const { pushMeasurement } = await loadTelemetry();
		await expect(pushMeasurement(MEASUREMENT.type, MEASUREMENT.values, CONTEXT)).resolves.toBeUndefined();
		expect(faroPushMeasurement).not.toHaveBeenCalled();
	});
});
