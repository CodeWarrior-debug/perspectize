/**
 * The rollup's edit icon opens the perspective the server named (`minePerspectiveID`), even when
 * that perspective is older than the viewer's listed page. A blank create form must never open
 * for an item that already has one.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/svelte';
import PerspectivesWorkspace from '#lib/components/perspectives/PerspectivesWorkspace.svelte';
import type { PerspectiveItem } from '#lib/queries/perspectives/index.js';
import TestWrapper from '../helpers/TestWrapper.svelte';
import { makeClient } from '../helpers/queryBudget';

/** The workspace mounts query-backed children (the details modal), so render it under a client. */
function renderWorkspace() {
	return render(TestWrapper, { queryClient: makeClient(), component: PerspectivesWorkspace });
}

vi.mock('#lib/components/PerspectivePopover.svelte', async () => {
	const mod = await import('../helpers/FakePerspectiveEditor.svelte');
	return { default: mod.default };
});
vi.mock('#lib/components/perspectives/PerspectivesListView.svelte', async () => {
	const mod = await import('../helpers/FakePerspectivesListView.svelte');
	return { default: mod.default };
});
vi.mock('#lib/components/perspectives/ContentMetricsView.svelte', async () => {
	const mod = await import('../helpers/FakeContentMetricsView.svelte');
	return { default: mod.default };
});

const mocks = vi.hoisted(() => ({
	url: 'http://localhost/perspectives',
	byContent: new Map<string, unknown[]>(),
	fetchPerspective: vi.fn(),
	toastError: vi.fn(),
}));

vi.mock('$app/state', () => ({
	page: {
		get url() {
			return new URL(mocks.url);
		},
	},
}));
vi.mock('$app/navigation', () => ({ goto: vi.fn() }));
vi.mock('#lib/auth/useAuthState.js', () => ({ useAuthState: () => ({ userId: 7 }) }));
vi.mock('#lib/queries/users/useMe.svelte.js', () => ({ useMe: () => ({ me: { id: '7' } }) }));
vi.mock('#lib/queries/content/useContentDetails.js', () => ({ useContentDetails: () => ({ data: undefined }) }));
vi.mock('#lib/queries/perspectives/viewerPerspectives.js', () => ({
	useViewerPerspectives: () => ({
		get byContent() {
			return mocks.byContent;
		},
	}),
}));
vi.mock('#lib/queries/perspectives/useFetchPerspective.js', () => ({
	useFetchPerspective: () => mocks.fetchPerspective,
}));
vi.mock('svelte-sonner', () => ({ toast: { error: mocks.toastError } }));

function perspective(id: string, contentID: string): PerspectiveItem {
	return {
		id,
		userID: '7',
		contentID,
		quality: null,
		agreement: null,
		importance: null,
		confidence: null,
		like: null,
		review: null,
		privacy: 'PUBLIC',
		description: null,
		primaryPerspectiveID: null,
		relatedPerspectiveIDs: null,
		customFields: null,
		feelings: null,
		createdAt: '2026-01-01T00:00:00Z',
		updatedAt: '2026-01-01T00:00:00Z',
	};
}

function deferred<T>() {
	let resolve!: (value: T) => void;
	let reject!: (reason: unknown) => void;
	const promise = new Promise<T>((res, rej) => {
		resolve = res;
		reject = rej;
	});
	return { promise, resolve, reject };
}

describe('PerspectivesWorkspace rollup edit icon', () => {
	beforeEach(() => {
		mocks.url = 'http://localhost/perspectives';
		mocks.byContent = new Map();
		mocks.fetchPerspective.mockReset();
		mocks.toastError.mockClear();
	});

	it('shows nothing while the server-named perspective loads, then edits it', async () => {
		const lookup = deferred<PerspectiveItem | null>();
		mocks.fetchPerspective.mockReturnValue(lookup.promise);
		renderWorkspace();

		await fireEvent.click(screen.getByRole('button', { name: 'Open older perspective' }));
		expect(mocks.fetchPerspective).toHaveBeenCalledWith('900');
		expect(screen.queryByTestId('fake-perspective-editor')).toBeNull();

		lookup.resolve(perspective('900', '42'));
		const editor = await screen.findByTestId('fake-perspective-editor');
		expect(editor).toHaveAttribute('data-existing-id', '900');
	});

	it('uses the viewer list entry without a lookup when the perspective is listed', async () => {
		mocks.byContent = new Map([['42', [perspective('900', '42')]]]);
		renderWorkspace();

		await fireEvent.click(screen.getByRole('button', { name: 'Open older perspective' }));
		expect(await screen.findByTestId('fake-perspective-editor')).toHaveAttribute('data-existing-id', '900');
		expect(mocks.fetchPerspective).not.toHaveBeenCalled();
	});

	it('never opens a blank create form when the lookup fails', async () => {
		mocks.fetchPerspective.mockRejectedValue(new Error('network down'));
		renderWorkspace();

		await fireEvent.click(screen.getByRole('button', { name: 'Open older perspective' }));
		await waitFor(() => expect(mocks.toastError).toHaveBeenCalled());
		expect(screen.queryByTestId('fake-perspective-editor')).toBeNull();
	});

	it('never opens a blank create form when the server returns no perspective', async () => {
		mocks.fetchPerspective.mockResolvedValue(null);
		renderWorkspace();

		await fireEvent.click(screen.getByRole('button', { name: 'Open older perspective' }));
		await waitFor(() => expect(mocks.toastError).toHaveBeenCalled());
		expect(screen.queryByTestId('fake-perspective-editor')).toBeNull();
	});

	it('opens a create form for an item the server reports no perspective on', async () => {
		renderWorkspace();

		await fireEvent.click(screen.getByRole('button', { name: 'Open item with no perspective' }));
		expect(await screen.findByTestId('fake-perspective-editor')).toHaveAttribute('data-existing-id', '');
		expect(mocks.fetchPerspective).not.toHaveBeenCalled();
	});
});

describe('PerspectivesWorkspace perspective rows', () => {
	beforeEach(() => {
		mocks.url = 'http://localhost/perspectives?tab=perspectives';
		mocks.byContent = new Map();
	});

	it("shows another member's perspective read-only, with the full written text", async () => {
		renderWorkspace();

		await fireEvent.click(screen.getByRole('button', { name: "Open another member's row" }));
		const dialog = await screen.findByRole('dialog', { name: 'Perspective' });
		expect(dialog).toHaveTextContent('A long review worth reading in full.');
		expect(dialog).toHaveTextContent('ada');
		expect(dialog).toHaveTextContent('Quality');
		expect(dialog).toHaveTextContent('9.0');
		expect(dialog).toHaveTextContent('Clarity');
		expect(dialog).toHaveTextContent('6.5');
		expect(dialog).toHaveTextContent('4.2');
		expect(within(dialog).queryByRole('textbox')).toBeNull();
		expect(within(dialog).queryByRole('button', { name: /save|delete/i })).toBeNull();
		expect(screen.queryByTestId('fake-perspective-editor')).toBeNull();
	});

	it('shows the description when the review is empty, for a row with no content', async () => {
		renderWorkspace();

		await fireEvent.click(screen.getByRole('button', { name: 'Open a standalone row' }));
		const dialog = await screen.findByRole('dialog', { name: 'Perspective' });
		expect(dialog).toHaveTextContent('Only a description here.');
	});

	it("opens the editor for the viewer's own row", async () => {
		renderWorkspace();

		await fireEvent.click(screen.getByRole('button', { name: 'Open my row' }));
		expect(await screen.findByTestId('fake-perspective-editor')).toHaveAttribute('data-existing-id', '501');
		expect(screen.queryByRole('dialog', { name: 'Perspective' })).toBeNull();
	});
});
