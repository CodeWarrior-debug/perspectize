import { describe, it, expect, vi, afterEach } from 'vitest';
import { gql } from 'graphql-request';
import {
	OPERATION_NAME_PATTERN,
	OPERATION_PARAM,
	operationNameFromBody,
	tagUrl,
	taggedFetch,
} from '#lib/queries/operationTag.js';
import { GRAPHQL_ENDPOINT, graphqlRequestAnonymous } from '#lib/queries/client.js';

vi.mock('#lib/auth/index.js', () => ({
	DEMO_MODE: false,
	getAuthToken: vi.fn(async () => null),
}));
vi.mock('$app/env', () => ({ browser: true }));

afterEach(() => {
	vi.unstubAllGlobals();
});

describe('OPERATION_PARAM and OPERATION_NAME_PATTERN', () => {
	it('match the backend contract', () => {
		expect(OPERATION_PARAM).toBe('op');
		expect(OPERATION_NAME_PATTERN).toEqual(/^[A-Za-z_][A-Za-z0-9_]{0,63}$/);
	});
});

describe('tagUrl', () => {
	it('appends the operation as the first query parameter', () => {
		expect(tagUrl('https://api.test/graphql', 'ListContent')).toBe('https://api.test/graphql?op=ListContent');
	});

	it('appends to an existing query string with &', () => {
		expect(tagUrl('https://api.test/graphql?x=1', 'ListContent')).toBe('https://api.test/graphql?x=1&op=ListContent');
	});

	it('keeps a relative URL relative', () => {
		expect(tagUrl('/graphql', 'ListContent')).toBe('/graphql?op=ListContent');
	});

	it('returns the URL unchanged when there is no operation name', () => {
		expect(tagUrl('https://api.test/graphql', null)).toBe('https://api.test/graphql');
	});
});

describe('operationNameFromBody', () => {
	it('reads operationName from a JSON string body', () => {
		expect(
			operationNameFromBody(JSON.stringify({ query: 'query ListContent { a }', operationName: 'ListContent' })),
		).toBe('ListContent');
	});

	it('returns null when operationName is missing', () => {
		expect(operationNameFromBody(JSON.stringify({ query: '{ a }' }))).toBeNull();
	});

	it('returns null for an invalid JSON string', () => {
		expect(operationNameFromBody('{not json')).toBeNull();
	});

	it('returns null for a non-string body', () => {
		expect(operationNameFromBody(new FormData())).toBeNull();
		expect(operationNameFromBody(undefined)).toBeNull();
	});

	it.each(['a-b', '1x', 'a'.repeat(65)])('returns null for the invalid name %s', (name) => {
		expect(operationNameFromBody(JSON.stringify({ operationName: name }))).toBeNull();
	});
});

describe('taggedFetch', () => {
	it('passes the tagged URL and the original init for a tagged body', async () => {
		const stub = vi.fn(async () => new Response('{}'));
		vi.stubGlobal('fetch', stub);
		const init: RequestInit = {
			method: 'POST',
			body: JSON.stringify({ query: 'query ListContent { a }', operationName: 'ListContent' }),
		};

		await taggedFetch('https://api.test/graphql', init);

		expect(stub).toHaveBeenCalledWith('https://api.test/graphql?op=ListContent', init);
	});

	it('passes the original URL when the body has no valid operation name', async () => {
		const stub = vi.fn(async () => new Response('{}'));
		vi.stubGlobal('fetch', stub);
		const init: RequestInit = { method: 'POST', body: JSON.stringify({ query: '{ a }' }) };

		await taggedFetch('https://api.test/graphql', init);

		expect(stub).toHaveBeenCalledWith('https://api.test/graphql', init);
	});

	it('passes a Request input through untouched', async () => {
		const stub = vi.fn(async () => new Response('{}'));
		vi.stubGlobal('fetch', stub);
		const request = new Request('https://api.test/graphql', { method: 'POST', body: '{}' });

		await taggedFetch(request, undefined);

		expect(stub).toHaveBeenCalledWith(request, undefined);
	});
});

describe('GraphQL client', () => {
	it('sends the operation name as ?op= for a named document', async () => {
		const stub = vi.fn(
			async () =>
				new Response(JSON.stringify({ data: { a: 1 } }), {
					headers: { 'Content-Type': 'application/json' },
				}),
		);
		vi.stubGlobal('fetch', stub);
		const document = gql`
			query ListContent {
				a
			}
		`;

		await graphqlRequestAnonymous(document);

		expect(stub).toHaveBeenCalledWith(`${GRAPHQL_ENDPOINT}?op=ListContent`, expect.anything());
	});
});
