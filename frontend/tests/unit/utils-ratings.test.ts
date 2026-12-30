import { describe, it, expect } from 'vitest';
import { ratingToDisplay, RATING_STEP, RATING_MIN, RATING_MAX, RATING_DEFAULT_DISPLAY } from '#lib/utils/ratings.js';

describe('ratingToDisplay', () => {
	it('converts 0 to "0.000"', () => {
		expect(ratingToDisplay(0)).toBe('0.000');
	});

	it('converts 5000 to "5.000"', () => {
		expect(ratingToDisplay(5000)).toBe('5.000');
	});

	it('converts 10000 to "10.000"', () => {
		expect(ratingToDisplay(10000)).toBe('10.000');
	});

	it('converts 2575 correctly (rounds to 3 decimals)', () => {
		// 2575 / 1000 = 2.575
		expect(ratingToDisplay(2575)).toBe('2.575');
	});

	it('converts 9234 to "9.234"', () => {
		expect(ratingToDisplay(9234)).toBe('9.234');
	});

	it('converts 1 to "0.001"', () => {
		expect(ratingToDisplay(1)).toBe('0.001');
	});
});
describe('constants', () => {
	it('RATING_STEP is 0.25', () => {
		expect(RATING_STEP).toBe(0.25);
	});

	it('RATING_MIN is 0', () => {
		expect(RATING_MIN).toBe(0);
	});

	it('RATING_MAX is 10', () => {
		expect(RATING_MAX).toBe(10);
	});

	it('RATING_DEFAULT_DISPLAY is 5.0', () => {
		expect(RATING_DEFAULT_DISPLAY).toBe(5.0);
	});
});
