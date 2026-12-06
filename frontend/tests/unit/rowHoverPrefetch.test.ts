/**
 * createRowHoverPrefetch: a row hovered for the delay prefetches its details once;
 * a pass-over shorter than the delay prefetches nothing.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createRowHoverPrefetch } from '#lib/utils/rowHoverPrefetch.js';

let prefetch: ReturnType<typeof vi.fn<(id: string) => void>>;

beforeEach(() => {
	vi.useFakeTimers();
	prefetch = vi.fn<(id: string) => void>();
});

afterEach(() => {
	vi.useRealTimers();
});

describe('createRowHoverPrefetch', () => {
	it('prefetches once after 300ms of continuous hover', () => {
		const hover = createRowHoverPrefetch(prefetch);
		hover.over('7');
		vi.advanceTimersByTime(299);
		expect(prefetch).not.toHaveBeenCalled();
		vi.advanceTimersByTime(1);
		expect(prefetch).toHaveBeenCalledTimes(1);
		expect(prefetch).toHaveBeenCalledWith('7');
		vi.advanceTimersByTime(5000);
		expect(prefetch).toHaveBeenCalledTimes(1);
	});

	it('prefetches nothing when the pointer leaves before 300ms', () => {
		const hover = createRowHoverPrefetch(prefetch);
		hover.over('7');
		vi.advanceTimersByTime(200);
		hover.out();
		vi.advanceTimersByTime(1000);
		expect(prefetch).not.toHaveBeenCalled();
	});

	it('repeated over events on the same row do not restart the delay', () => {
		const hover = createRowHoverPrefetch(prefetch);
		hover.over('7');
		vi.advanceTimersByTime(200);
		hover.over('7');
		vi.advanceTimersByTime(100);
		expect(prefetch).toHaveBeenCalledTimes(1);
	});

	it('moving between cells of the same row (out then over) keeps the timer', () => {
		const hover = createRowHoverPrefetch(prefetch);
		hover.over('7');
		vi.advanceTimersByTime(200);
		hover.out();
		hover.over('7');
		vi.advanceTimersByTime(100);
		expect(prefetch.mock.calls).toEqual([['7']]);
	});

	it('moving to another row cancels the first and times the second', () => {
		const hover = createRowHoverPrefetch(prefetch);
		hover.over('7');
		vi.advanceTimersByTime(200);
		hover.over('8');
		vi.advanceTimersByTime(299);
		expect(prefetch).not.toHaveBeenCalled();
		vi.advanceTimersByTime(1);
		expect(prefetch.mock.calls).toEqual([['8']]);
	});

	it('honours a custom delay', () => {
		const hover = createRowHoverPrefetch(prefetch, 50);
		hover.over('7');
		vi.advanceTimersByTime(50);
		expect(prefetch).toHaveBeenCalledTimes(1);
	});
});
