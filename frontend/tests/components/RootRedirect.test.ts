/**
 * `/` is rendered only for signed-in visitors (guests see GuestLanding from the root layout) and
 * forwards them to the Library at /content-library, keeping the query and hash so old deep links
 * still open the same view.
 *
 * The forward runs after every navigation that lands on `/`, not only on mount: right after a
 * modal sign-in, Clerk navigates to its afterSignIn URL (`/`), which cancels a forward already in
 * flight and reuses the mounted page, so a mount-only forward left `/` blank.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render } from '@testing-library/svelte';
import { afterNavigate, goto } from '$app/navigation';
import { mockPageState } from '../setup';

type AfterNavigateCallback = Parameters<typeof afterNavigate>[0];
type AfterNavigate = Parameters<AfterNavigateCallback>[0];

vi.mock('#lib/components/library/ContentLibrary.svelte', () => ({
	default: vi.fn(() => ({ $$: {}, $set: vi.fn(), $on: vi.fn(), $destroy: vi.fn() })),
}));

import RootPage from '../../src/routes/+page.svelte';

/** A later navigation that lands on `/` while the page stays mounted: SvelteKit runs every registered afterNavigate callback. */
function navigateHere(to: string, callbacks: Array<(n: AfterNavigate) => void>) {
	mockPageState.url = new URL(to);
	for (const cb of callbacks) cb({ to: { url: mockPageState.url } } as AfterNavigate);
}

describe('root page (/)', () => {
	let callbacks: Array<(n: AfterNavigate) => void>;

	beforeEach(() => {
		vi.clearAllMocks();
		callbacks = [];
		// Register only, as SvelteKit does. The root layout mounts this page behind the Clerk gate,
		// after the first navigation has finished, so afterNavigate gets no call on mount.
		vi.mocked(afterNavigate).mockImplementation((cb) => {
			callbacks.push(cb);
		});
	});

	it('replaces / with /content-library', () => {
		mockPageState.url = new URL('http://localhost/');
		render(RootPage);
		expect(goto).toHaveBeenCalledWith('/content-library', { replace: true });
	});

	it('keeps an old deep link: /?open=<id> opens the same item on the Library', () => {
		mockPageState.url = new URL('http://localhost/?open=42');
		render(RootPage);
		expect(goto).toHaveBeenCalledWith('/content-library?open=42', { replace: true });
	});

	it('keeps grid filters and the hash', () => {
		mockPageState.url = new URL('http://localhost/?f.type=movie&page=2#top');
		render(RootPage);
		expect(goto).toHaveBeenCalledWith('/content-library?f.type=movie&page=2#top', { replace: true });
	});

	it('forwards again when a later navigation lands back on / (Clerk afterSignIn redirect)', () => {
		mockPageState.url = new URL('http://localhost/');
		render(RootPage);
		vi.mocked(goto).mockClear();

		navigateHere('http://localhost/', callbacks);

		expect(goto).toHaveBeenCalledTimes(1);
		expect(goto).toHaveBeenCalledWith('/content-library', { replace: true });
	});
});
