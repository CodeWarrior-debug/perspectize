import { describe, it, expect } from 'vitest';
import { urlParamsToGraphQLFilter } from '#lib/utils/gridUrlState.js';

describe('webpage column filters in All Items mode', () => {
	it('sends Site and Author as server text filters', () => {
		expect(urlParamsToGraphQLFilter({ site: 'verge', webauthor: 'ada' }, '')).toEqual({
			webPageSiteContains: 'verge',
			webPageAuthorContains: 'ada',
		});
	});

	it('sends Published as a date range', () => {
		expect(urlParamsToGraphQLFilter({ webdate: '2024-01-01..2024-06-30' }, '')).toEqual({
			publishedAfter: '2024-01-01',
			publishedBefore: '2024-06-30',
		});
	});

	it.each([
		[{ date: '2024-03-01..2024-12-31', webdate: '2024-01-01..2024-06-30' }],
		[{ webdate: '2024-01-01..2024-06-30', date: '2024-03-01..2024-12-31' }],
	])('keeps the narrower bounds when Date and Published are both set, in either order', (filters) => {
		expect(urlParamsToGraphQLFilter(filters, '')).toEqual({
			publishedAfter: '2024-03-01',
			publishedBefore: '2024-06-30',
		});
	});
});
