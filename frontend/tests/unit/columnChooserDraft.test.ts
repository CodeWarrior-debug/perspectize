import { describe, it, expect } from 'vitest';
import { commitFrom, resetDraft, startDraft, toggleChart, toggleColumn } from '#lib/utils/columnChooserDraft.js';

const committed = { views: true, likes: false, tags: true };
const charts = { views: false };
const defaults = { views: true, likes: true, tags: false };

describe('column chooser draft', () => {
	it('toggling returns new objects and never mutates the committed layout or charts', () => {
		const c = { ...committed };
		const ch = { ...charts };
		const d0 = startDraft(c, ch);
		const d1 = toggleColumn(d0, 'likes', true);
		const d2 = toggleChart(d1, 'views', true);
		expect(d1).not.toBe(d0);
		expect(d1.layout).not.toBe(d0.layout);
		expect(d2.charts).not.toBe(d1.charts);
		expect(d1.layout.likes).toBe(true);
		expect(d0.layout.likes).toBe(false);
		expect(c).toEqual(committed);
		expect(ch).toEqual(charts);
	});

	it('gives no commit when nothing changed', () => {
		expect(commitFrom(startDraft(committed, charts), committed, charts, false)).toBeNull();
		expect(commitFrom(startDraft(committed, charts), committed, charts, true)).toBeNull();
	});

	it('gives no commit for a tick then an untick of the same column', () => {
		let d = startDraft(committed, charts);
		d = toggleColumn(d, 'likes', true);
		d = toggleColumn(d, 'likes', false);
		expect(commitFrom(d, committed, charts, true)).toBeNull();
	});

	it('commits the full draft layout after a tick', () => {
		const d = toggleColumn(startDraft(committed, charts), 'likes', true);
		expect(commitFrom(d, committed, charts, false)).toEqual({
			layout: { views: true, likes: true, tags: true },
			charts,
		});
	});

	it('Reset sets the draft to the defaults, and closing then clears the saved layout', () => {
		const d = resetDraft(startDraft(committed, charts), defaults);
		expect(d.layout).toEqual(defaults);
		expect(d.reset).toBe(true);
		expect(commitFrom(d, committed, charts, true)).toEqual({ layout: null, charts });
	});

	it('Reset on a view with no saved layout changes nothing', () => {
		const d = resetDraft(startDraft(committed, charts), defaults);
		expect(commitFrom(d, committed, charts, false)).toBeNull();
	});

	it('Reset followed by a toggle commits a full layout', () => {
		let d = resetDraft(startDraft(committed, charts), defaults);
		d = toggleColumn(d, 'tags', true);
		expect(d.reset).toBe(false);
		expect(commitFrom(d, committed, charts, true)).toEqual({
			layout: { views: true, likes: true, tags: true },
			charts,
		});
	});

	it('a chart-only change commits the committed layout and the new charts', () => {
		const d = toggleChart(startDraft(committed, charts), 'views', true);
		expect(commitFrom(d, committed, charts, true)).toEqual({ layout: committed, charts: { views: true } });
	});

	it('a chart-only change on a view with no saved layout keeps it unsaved', () => {
		const d = toggleChart(startDraft(committed, charts), 'views', true);
		expect(commitFrom(d, committed, charts, false)).toEqual({ layout: null, charts: { views: true } });
	});

	it('a chart flag switched on then off again is no change', () => {
		let d = toggleChart(startDraft(committed, charts), 'likes', true);
		d = toggleChart(d, 'likes', false);
		expect(commitFrom(d, committed, charts, true)).toBeNull();
	});
});
