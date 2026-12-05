import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/svelte';
import LibraryPerspectiveDeepLink from '#lib/components/library/LibraryPerspectiveDeepLink.svelte';
import { preloadLazy } from '../helpers/warmUp';

// The real PerspectivePopover needs a QueryClientProvider and Clerk context; the fake records the
// props the deep link passes (content id and name) so the test can assert which item opens.
vi.mock('#lib/components/PerspectivePopover.svelte', async () => {
	const mod = await import('../helpers/FakePerspectivePopover.svelte');
	return { default: mod.default };
});

const mocks = vi.hoisted(() => ({
	url: new URL('http://localhost/content-library'),
	goto: vi.fn(),
	me: { id: '7' } as { id: string } | null,
	details: undefined as undefined | { contentByID: { id: string; name: string } | null },
}));

vi.mock('$app/state', () => ({
	page: {
		get url() {
			return mocks.url;
		},
	},
}));
vi.mock('$app/navigation', () => ({ goto: mocks.goto }));
vi.mock('#lib/queries/users/useMe.svelte.js', () => ({
	useMe: () => ({
		get me() {
			return mocks.me;
		},
	}),
}));
vi.mock('#lib/queries/perspectives/viewerPerspectives.js', () => ({
	useViewerPerspectives: () => ({ byContent: new Map() }),
}));
vi.mock('#lib/queries/content/useContentDetails.js', () => ({
	useContentDetails: () => ({
		get data() {
			return mocks.details;
		},
	}),
}));

// The component renders the editor through {#await import(...)}: load it up front so the
// assertions wait on the UI, not on Vite's first transform of the module.
preloadLazy(() => import('#lib/components/PerspectivePopover.svelte'));

function openLibraryAt(search: string) {
	mocks.url = new URL(`http://localhost/content-library${search}`);
}

describe('LibraryPerspectiveDeepLink', () => {
	beforeEach(() => {
		mocks.goto.mockClear();
		mocks.me = { id: '7' };
		mocks.details = { contentByID: { id: '42', name: 'Dune' } };
	});

	it('opens nothing when the URL has no perspective param', () => {
		openLibraryAt('');
		render(LibraryPerspectiveDeepLink);

		expect(screen.queryByTestId('fake-perspective-popover')).toBeNull();
		expect(mocks.goto).not.toHaveBeenCalled();
	});

	it('opens the editor for the linked item and strips the param', async () => {
		openLibraryAt('?perspective=42');
		render(LibraryPerspectiveDeepLink);

		const popover = await screen.findByTestId('fake-perspective-popover');
		expect(popover).toHaveAttribute('data-content-id', '42');
		expect(popover).toHaveTextContent('Perspective popover for Dune');
		expect(mocks.goto).toHaveBeenCalledWith('/content-library', { replace: true, reset: false });
	});

	it('keeps the other query params when it strips the perspective param', async () => {
		openLibraryAt('?q=dune&perspective=42');
		render(LibraryPerspectiveDeepLink);

		await screen.findByTestId('fake-perspective-popover');
		expect(mocks.goto).toHaveBeenCalledWith('?q=dune', { replace: true, reset: false });
	});

	it('waits for the item before opening the editor', () => {
		openLibraryAt('?perspective=42');
		mocks.details = undefined;
		render(LibraryPerspectiveDeepLink);

		expect(screen.queryByTestId('fake-perspective-popover')).toBeNull();
	});

	it('does not open the editor when signed out', () => {
		openLibraryAt('?perspective=42');
		mocks.me = null;
		render(LibraryPerspectiveDeepLink);

		expect(screen.queryByTestId('fake-perspective-popover')).toBeNull();
	});
});
