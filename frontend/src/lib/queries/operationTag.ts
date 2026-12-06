/**
 * Query parameter on the GraphQL endpoint URL that carries the operation name. Every request
 * shares one path, so this is what tells the requests apart in telemetry.
 */
export const OPERATION_PARAM = 'op';

/** The operation names the backend accepts. Anything else leaves the URL untagged. */
export const OPERATION_NAME_PATTERN = /^[A-Za-z_][A-Za-z0-9_]{0,63}$/;

/** The operationName of a JSON request body, or null when it is absent, malformed or not a valid name. */
export function operationNameFromBody(body: unknown): string | null {
	if (typeof body !== 'string') return null;
	let parsed: unknown;
	try {
		parsed = JSON.parse(body);
	} catch {
		return null;
	}
	const name = (parsed as { operationName?: unknown } | null)?.operationName;
	return typeof name === 'string' && OPERATION_NAME_PATTERN.test(name) ? name : null;
}

/**
 * Append the operation as a query parameter. String logic, not URL serialisation, so a relative
 * URL stays relative.
 */
export function tagUrl(url: string, operationName: string | null): string {
	if (operationName === null) return url;
	const separator = url.includes('?') ? '&' : '?';
	return `${url}${separator}${OPERATION_PARAM}=${operationName}`;
}

/**
 * A fetch that tags the URL of a GraphQL request with its operation name. Passed to GraphQLClient,
 * which reads the body it builds. fetch is resolved per call so a fetch patched after import
 * (Faro's instrumentation) still sees the request. A Request input passes through untouched.
 */
export function taggedFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
	if (typeof input === 'string' || input instanceof URL) {
		const tagged = tagUrl(input.toString(), operationNameFromBody(init?.body));
		return globalThis.fetch(tagged, init);
	}
	return globalThis.fetch(input, init);
}
