/**
 * The Library's column chooser state: what the dialog is seeded with, and what a commit (or the
 * column-switch toast's Revert) saves, so the list's field set follows. The grid is not mounted
 * here; applying to it is skipped when no grid is ready.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { toast } from 'svelte-sonner';
import { createLibraryColumnChooser } from '#lib/components/library/libraryColumnChooser.svelte.js';
import { libraryChosenColIds, libraryListQuery, savedLayoutFor } from '#lib/queries/content/libraryListQuery.js';
import { defaultLayout, loadLayout, saveLayout, type ColumnLayout } from '#lib/utils/columnLayouts.js';
import { columnViewFor, soloTypeFilter, type ColumnView } from '#lib/utils/grid-config.js';
import { defaultColumnVisibility, togglableColIds, LIBRARY_COLUMNS } from '#lib/utils/libraryColumns/index.js';
import { loadChartFlags } from '#lib/utils/columnChartSettings.js';
import { commitFrom, startDraft } from '#lib/utils/columnChooserDraft.js';
import { parseGridParams } from '#lib/utils/gridUrlState.js';
import type { GridHandle } from '#lib/utils/gridHandle.svelte.js';
import type { ContentItem } from '#lib/queries/content/index.js';

vi.mock('svelte-sonner', () => ({ toast: { warning: vi.fn() } }));

const params = (qs: string) => parseGridParams(new URLSearchParams(qs));

/** A grid that never became ready (card mode, or not mounted yet). */
const noGrid = {
	api: null,
	ready: false,
	live: () => null,
	afterFrame: () => () => {},
} as unknown as GridHandle<ContentItem>;

function makeChooser(opts: { view?: ColumnView; isAdmin?: boolean } = {}) {
	let view: ColumnView = opts.view ?? 'general';
	const setFlags = vi.fn();
	const chooser = createLibraryColumnChooser({
		grid: noGrid,
		view: () => view,
		defaults: () => defaultLayout('lg', view, null),
		isAdmin: () => opts.isAdmin ?? false,
		charts: () => ({ pickerColumns: [], pickerFlags: {}, setFlags }),
	});
	return { chooser, setFlags, setView: (v: ColumnView) => (view = v) };
}

beforeEach(() => {
	localStorage.clear();
	vi.mocked(toast.warning).mockClear();
});
afterEach(() => vi.restoreAllMocks());

describe('createLibraryColumnChooser', () => {
	it('dialogProps is computed once per layout change, not on every read', () => {
		const { chooser } = makeChooser();
		const first = chooser.dialogProps;
		const getItem = vi.spyOn(Storage.prototype, 'getItem');
		expect(chooser.dialogProps).toBe(first);
		expect(getItem).not.toHaveBeenCalled();
		chooser.commit({ layout: { ...first.committed, views: false }, charts: {} });
		expect(chooser.dialogProps).not.toBe(first);
		expect(chooser.dialogProps.committed.views).toBe(false);
	});

	it('seeds the dialog with the saved layout over the view defaults, offering only togglable columns', () => {
		saveLayout('general', { views: false });
		const { chooser } = makeChooser();
		const { committed, customLayout, defaults } = chooser.dialogProps;
		expect(customLayout).toBe(true);
		expect(committed.views).toBe(false);
		// No saved entry: the view's default.
		expect(committed.likes).toBe(defaultLayout('lg', 'general').likes);
		expect(Object.keys(committed).sort()).toEqual([...togglableColIds(false)].sort());
		expect(Object.keys(defaults).sort()).toEqual([...togglableColIds(false)].sort());
	});

	it('offers the Internal group to admins only', () => {
		expect(makeChooser().chooser.dialogProps.groups.map((g) => g.legend)).toEqual(['Columns']);
		expect(makeChooser({ isAdmin: true }).chooser.dialogProps.groups.map((g) => g.legend)).toEqual([
			'Columns',
			'Internal',
		]);
	});

	it('a commit saves the layout, sets the chart flags and bumps layoutVersion once', () => {
		const { chooser, setFlags } = makeChooser();
		const committed = chooser.dialogProps.committed;
		chooser.commit({ layout: { ...committed, views: false }, charts: { views: true } });
		expect(loadLayout('general')?.views).toBe(false);
		expect(setFlags).toHaveBeenCalledExactlyOnceWith({ views: true });
		expect(chooser.layoutVersion).toBe(1);
		expect(chooser.customLayout).toBe(true);
	});

	it('persists a false override for an inherited default', () => {
		saveLayout('general', { description: false });
		const { chooser } = makeChooser();
		const { committed } = chooser.dialogProps;
		const inherited = Object.keys(committed).find((id) => committed[id] && id !== 'description')!;
		chooser.commit({ layout: { [inherited]: false }, charts: {} });
		expect(loadLayout('general')?.[inherited]).toBe(false);
		expect(chooser.dialogProps.committed[inherited]).toBe(false);
	});

	it('a chart-only change does not materialize defaults into the saved layout', () => {
		saveLayout('general', { views: false });
		const { chooser, setFlags } = makeChooser();
		const { committed, chartFlags, customLayout } = chooser.dialogProps;
		const draft = { ...startDraft(committed, chartFlags), charts: { views: true } };
		chooser.commit(commitFrom(draft, committed, chartFlags, customLayout)!);
		expect(setFlags).toHaveBeenCalledExactlyOnceWith({ views: true });
		expect(loadLayout('general')).toEqual({ views: false });
	});

	it('a commit with layout null clears the saved layout', () => {
		saveLayout('general', { views: false });
		const { chooser } = makeChooser();
		chooser.commit({ layout: null, charts: {} });
		expect(loadLayout('general')).toBeNull();
		expect(chooser.layoutVersion).toBe(1);
		expect(chooser.customLayout).toBe(false);
	});

	it('a commit keeps saved entries the dialog did not offer (Internal columns for a non-admin)', () => {
		saveLayout('general', { contentId: true });
		const { chooser } = makeChooser();
		chooser.commit({ layout: { ...chooser.dialogProps.committed, views: false }, charts: {} });
		expect(loadLayout('general')?.contentId).toBe(true);
	});

	it('a close with no change commits nothing, so layoutVersion stays', () => {
		const { chooser } = makeChooser();
		const { committed, chartFlags, customLayout, onCommit } = chooser.dialogProps;
		const c = commitFrom(startDraft(committed, chartFlags), committed, chartFlags, customLayout);
		if (c) onCommit(c);
		expect(chooser.layoutVersion).toBe(0);
		expect(loadLayout('general')).toBeNull();
	});

	it('a commit that matches what is already stored does not bump layoutVersion', () => {
		saveLayout('general', { ...defaultLayout('lg', 'general'), views: false });
		const { chooser } = makeChooser();
		chooser.commit({ layout: chooser.dialogProps.committed, charts: loadChartFlags() });
		expect(chooser.layoutVersion).toBe(0);
	});

	it('Revert on the column-switch toast saves the previous layout, bumps layoutVersion and moves the field set', () => {
		const p = params('f.type=movie');
		const before = libraryListQuery(p, savedLayoutFor(p)).fieldSetKey;
		const { chooser } = makeChooser({ view: 'movie' });
		const previous: ColumnLayout = Object.fromEntries(
			LIBRARY_COLUMNS.map((c) => [c.colId, ['channel', 'description'].includes(c.colId)]),
		);
		chooser.showSwitchToast('movie', previous);
		const opts = vi.mocked(toast.warning).mock.calls[0][1] as unknown as { action: { onClick: () => void } };
		opts.action.onClick();
		expect(loadLayout('movie')).toEqual(previous);
		expect(chooser.layoutVersion).toBe(1);
		expect(libraryListQuery(p, savedLayoutFor(p)).fieldSetKey).not.toBe(before);
	});

	it("the toast's Choose columns opens the chooser", () => {
		const { chooser } = makeChooser();
		chooser.showSwitchToast('movie', {});
		const opts = vi.mocked(toast.warning).mock.calls[0][1] as unknown as { cancel: { onClick: () => void } };
		opts.cancel.onClick();
		expect(chooser.open).toBe(true);
	});

	it("switching the type filter to a view with no saved layout gives that view's default field set", () => {
		const { chooser, setView } = makeChooser();
		chooser.commit({ layout: { ...chooser.dialogProps.committed, views: false, likes: false }, charts: {} });
		setView('movie');
		expect(chooser.customLayout).toBe(false);
		const p = params('f.type=movie');
		expect(savedLayoutFor(p)).toBeNull();
		const defaults = defaultColumnVisibility('lg', columnViewFor('movie'), soloTypeFilter('movie')).visible;
		expect(libraryChosenColIds(p, savedLayoutFor(p))).toEqual(libraryChosenColIds(p, null));
		for (const colId of defaults) expect(libraryChosenColIds(p, savedLayoutFor(p))).toContain(colId);
	});
});
