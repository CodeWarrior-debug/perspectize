import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/svelte';
import PerspectivePopover from '#lib/components/PerspectivePopover.svelte';
import { tick } from 'svelte';
import { toast } from 'svelte-sonner';
import type { PerspectiveItem } from '#lib/queries/perspectives/index.js';
import { warmUp } from '../helpers/warmUp';

const mocks = vi.hoisted(() => ({
	mockCreateMutateAsync: vi.fn(),
	mockUpdateMutateAsync: vi.fn(),
	mockDeleteMutate: vi.fn(),
	mockOnClose: vi.fn(),
	mockSaveDraft: vi.fn(),
	mockLoadDraft: vi.fn(() => null as string | null),
	mockClearDraft: vi.fn(),
	mockFetchTodos: vi.fn<(args: unknown) => Promise<unknown[]>>(async () => []),
	mockUpdateTodoMutateAsync: vi.fn(async () => ({})),
	mockToastWithAction: vi.fn(),
}));

vi.mock('#lib/queries/userTodos/useFetchUserTodos.js', () => ({
	useFetchUserTodos: vi.fn(() => mocks.mockFetchTodos),
}));

vi.mock('#lib/queries/userTodos/useUpdateUserTodo.js', () => ({
	useUpdateUserTodo: vi.fn(() => ({
		mutateAsync: mocks.mockUpdateTodoMutateAsync,
		isPending: false,
	})),
}));

vi.mock('#lib/utils/toast.js', () => ({
	toastWithAction: mocks.mockToastWithAction,
}));

vi.mock('#lib/utils/perspectiveDraft.js', () => ({
	draftKey: (contentId: number, userId: number) => `draft:${contentId}:${userId}`,
	saveDraft: mocks.mockSaveDraft,
	loadDraft: mocks.mockLoadDraft,
	clearDraft: mocks.mockClearDraft,
}));

vi.mock('#lib/components/CommentsEditor.svelte', async () => {
	const mod = await import('../helpers/FakeCommentsEditor.svelte');
	return { default: mod.default };
});

vi.mock('#lib/queries/perspectives/useCreatePerspective.js', () => ({
	useCreatePerspective: vi.fn(() => ({
		mutateAsync: mocks.mockCreateMutateAsync,
		isPending: false,
	})),
}));

vi.mock('#lib/queries/perspectives/useUpdatePerspective.js', () => ({
	useUpdatePerspective: vi.fn(() => ({
		mutateAsync: mocks.mockUpdateMutateAsync,
		isPending: false,
	})),
}));

vi.mock('#lib/queries/perspectives/useDeletePerspective.js', () => ({
	useDeletePerspective: vi.fn(() => ({
		mutate: mocks.mockDeleteMutate,
		isPending: false,
	})),
}));

vi.mock('svelte-sonner', () => ({
	toast: {
		success: vi.fn(),
		error: vi.fn(),
		info: vi.fn(),
	},
}));

const flushPromises = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

function renderPopover(props?: {
	contentId?: number;
	contentName?: string;
	existingPerspective?: any;
	userId?: number;
	open?: boolean;
	onClose?: () => void;
	readOnly?: boolean;
	byline?: string;
}) {
	const defaultProps = {
		contentId: 1,
		contentName: 'Test Content',
		userId: 42,
		onClose: mocks.mockOnClose,
		open: true,
		...props,
	};
	return render(PerspectivePopover, { props: defaultProps });
}

/** The editor mounts one section at a time, so a test opens the one it reads. */
const showSection = async (name: 'Ratings' | 'Feelings' | 'Review' | 'Sharing') => {
	await fireEvent.click(screen.getByRole('tab', { name: new RegExp(`^${name}`) }));
};

// Pay the component's first-render cost before any test, not inside the first
// one: under full-suite load it alone can pass the 5 s testTimeout (#728).
warmUp(() => renderPopover());

describe('PerspectivePopover component', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		mocks.mockLoadDraft.mockReturnValue(null);
		mocks.mockCreateMutateAsync.mockReset();
		mocks.mockUpdateMutateAsync.mockReset();
		mocks.mockCreateMutateAsync.mockResolvedValue({});
		mocks.mockUpdateMutateAsync.mockResolvedValue({});
	});

	describe('rendering', () => {
		it('renders without errors', () => {
			const { container } = renderPopover();
			expect(container).toBeTruthy();
		});

		it('renders dialog with "Add perspective" title when creating', async () => {
			renderPopover({ existingPerspective: null });
			await tick();
			expect(screen.getByText('Add perspective')).toBeInTheDocument();
		});

		it('names the dialog itself so screen readers announce it on open', async () => {
			renderPopover({ existingPerspective: null });
			await tick();
			expect(screen.getByRole('dialog', { name: 'Add perspective' })).toBeInTheDocument();
		});

		it('names the dialog "Edit perspective" when editing', async () => {
			renderPopover({ existingPerspective: { id: '1', quality: 7500, like: null } });
			await tick();
			expect(screen.getByRole('dialog', { name: 'Edit perspective' })).toBeInTheDocument();
		});

		it('renders dialog with "Edit perspective" title when editing', async () => {
			renderPopover({
				existingPerspective: {
					id: '1',
					quality: 7500,
					agreement: 5000,
					importance: 6000,
					confidence: 8000,
					like: null,
				},
			});
			await tick();
			expect(screen.getByText('Edit perspective')).toBeInTheDocument();
		});
	});

	describe('content display', () => {
		it('displays content name in dialog', async () => {
			renderPopover({ contentName: 'My Cool Video' });
			await tick();
			expect(screen.getByText('My Cool Video')).toBeInTheDocument();
		});

		it('displays different content names correctly', async () => {
			renderPopover({ contentName: 'Another Content' });
			await tick();
			expect(screen.getByText('Another Content')).toBeInTheDocument();
		});

		it('handles long content names', async () => {
			renderPopover({ contentName: 'A very long content name that might overflow' });
			await tick();
			const nameElement = screen.getByText('A very long content name that might overflow');
			expect(nameElement).toBeInTheDocument();
		});
	});

	describe('rating inputs', () => {
		it('renders four rating input labels', async () => {
			renderPopover();
			await tick();
			expect(screen.getByText('Quality')).toBeInTheDocument();
			expect(screen.getByText('Agreement')).toBeInTheDocument();
			expect(screen.getByText('Importance')).toBeInTheDocument();
			expect(screen.getByText('Confidence')).toBeInTheDocument();
		});

		it('renders all four rating inputs in a 2x2 grid', async () => {
			renderPopover();
			await tick();
			const labels = ['Quality', 'Agreement', 'Importance', 'Confidence'];
			for (const label of labels) {
				expect(screen.getByText(label)).toBeInTheDocument();
			}
		});

		it('populates rating values in edit mode', async () => {
			renderPopover({
				existingPerspective: {
					id: '1',
					quality: 7500,
					agreement: 5000,
					importance: 6000,
					confidence: 8000,
					like: null,
				},
			});
			await tick();
			// Values should be displayed (7.500, 5.000, 6.000, 8.000)
			expect(screen.getByDisplayValue('7.500')).toBeInTheDocument();
			expect(screen.getByDisplayValue('5.000')).toBeInTheDocument();
			expect(screen.getByDisplayValue('6.000')).toBeInTheDocument();
			expect(screen.getByDisplayValue('8.000')).toBeInTheDocument();
		});
	});

	describe('like buttons (thumbs up/down)', () => {
		it('renders thumbs up button', async () => {
			renderPopover();
			await tick();
			expect(screen.getByLabelText('Thumbs up')).toBeInTheDocument();
		});

		it('renders thumbs down button', async () => {
			renderPopover();
			await tick();
			expect(screen.getByLabelText('Thumbs down')).toBeInTheDocument();
		});

		it('renders overall section label', async () => {
			renderPopover();
			await tick();
			expect(screen.getByText('Overall')).toBeInTheDocument();
		});

		it('thumbs up button has aria-pressed attribute', async () => {
			renderPopover();
			await tick();
			const thumbsUp = screen.getByLabelText('Thumbs up');
			expect(thumbsUp.hasAttribute('aria-pressed')).toBe(true);
		});

		it('thumbs down button has aria-pressed attribute', async () => {
			renderPopover();
			await tick();
			const thumbsDown = screen.getByLabelText('Thumbs down');
			expect(thumbsDown.hasAttribute('aria-pressed')).toBe(true);
		});
	});

	// TODO: Re-enable Add More / Claim creation tests in a future phase
	// describe('add more button', () => { ... });
	// describe('claim textarea', () => { ... });

	describe('action buttons', () => {
		it('renders Cancel button', async () => {
			renderPopover();
			await tick();
			expect(screen.getByRole('button', { name: 'Cancel' })).toBeInTheDocument();
		});

		it('renders "Save perspective" button when creating', async () => {
			renderPopover({ existingPerspective: null });
			await tick();
			const submitBtn = screen.getByRole('button', { name: 'Save perspective' });
			expect(submitBtn).toBeInTheDocument();
		});

		it('renders "Save perspective" button when editing', async () => {
			renderPopover({
				existingPerspective: {
					id: '1',
					quality: 7500,
					agreement: null,
					importance: null,
					confidence: null,
					like: null,
				},
			});
			await tick();
			const submitBtn = screen.getByRole('button', { name: 'Save perspective' });
			expect(submitBtn).toBeInTheDocument();
		});
	});

	describe('dialog interaction', () => {
		it('calls onClose when Cancel button is clicked', async () => {
			renderPopover();
			await tick();
			const cancelBtn = screen.getByRole('button', { name: 'Cancel' });
			await fireEvent.click(cancelBtn);
			expect(mocks.mockOnClose).toHaveBeenCalled();
		});

		it('has About perspectives info button', async () => {
			renderPopover();
			await tick();
			expect(screen.getByLabelText('About perspectives')).toBeInTheDocument();
		});
	});

	describe('title and headers', () => {
		it('displays dialog title', async () => {
			renderPopover({ existingPerspective: null });
			await tick();
			expect(screen.getByText('Add perspective')).toBeInTheDocument();
		});

		it('dialog has header with content name', async () => {
			renderPopover({ contentName: 'Test Video' });
			await tick();
			expect(screen.getByText('Test Video')).toBeInTheDocument();
		});
	});

	describe('modes and state', () => {
		it('is in create mode when existingPerspective is null', async () => {
			renderPopover({ existingPerspective: null });
			await tick();
			expect(screen.getByText('Add perspective')).toBeInTheDocument();
			expect(screen.getByRole('button', { name: 'Save perspective' })).toBeInTheDocument();
		});

		it('is in edit mode when existingPerspective is provided', async () => {
			renderPopover({
				existingPerspective: {
					id: '1',
					quality: 7500,
					agreement: null,
					importance: null,
					confidence: null,
					like: 'THUMBS_UP',
				},
			});
			await tick();
			expect(screen.getByText('Edit perspective')).toBeInTheDocument();
			expect(screen.getByRole('button', { name: 'Save perspective' })).toBeInTheDocument();
		});

		it('populates like value from existingPerspective', async () => {
			renderPopover({
				existingPerspective: {
					id: '1',
					quality: null,
					agreement: null,
					importance: null,
					confidence: null,
					like: 'THUMBS_UP',
				},
			});
			await tick();
			const thumbsUp = screen.getByLabelText('Thumbs up');
			expect(thumbsUp.getAttribute('aria-pressed')).toBe('true');
		});
	});

	describe('thumbs toggle behavior', () => {
		it('clicking thumbs up toggles aria-pressed to true', async () => {
			renderPopover();
			await tick();
			const thumbsUp = screen.getByLabelText('Thumbs up');
			await fireEvent.click(thumbsUp);
			expect(thumbsUp.getAttribute('aria-pressed')).toBe('true');
		});

		it('clicking thumbs up twice toggles back to false', async () => {
			renderPopover();
			await tick();
			const thumbsUp = screen.getByLabelText('Thumbs up');
			await fireEvent.click(thumbsUp);
			await fireEvent.click(thumbsUp);
			expect(thumbsUp.getAttribute('aria-pressed')).toBe('false');
		});

		it('clicking thumbs down toggles aria-pressed to true', async () => {
			renderPopover();
			await tick();
			const thumbsDown = screen.getByLabelText('Thumbs down');
			await fireEvent.click(thumbsDown);
			expect(thumbsDown.getAttribute('aria-pressed')).toBe('true');
		});

		it('clicking thumbs down twice toggles back to false', async () => {
			renderPopover();
			await tick();
			const thumbsDown = screen.getByLabelText('Thumbs down');
			await fireEvent.click(thumbsDown);
			await fireEvent.click(thumbsDown);
			expect(thumbsDown.getAttribute('aria-pressed')).toBe('false');
		});

		it('clicking thumbs up then thumbs down switches selection', async () => {
			renderPopover();
			await tick();
			const thumbsUp = screen.getByLabelText('Thumbs up');
			const thumbsDown = screen.getByLabelText('Thumbs down');
			await fireEvent.click(thumbsUp);
			expect(thumbsUp.getAttribute('aria-pressed')).toBe('true');
			await fireEvent.click(thumbsDown);
			expect(thumbsDown.getAttribute('aria-pressed')).toBe('true');
			expect(thumbsUp.getAttribute('aria-pressed')).toBe('false');
		});

		it('populates THUMBS_DOWN from existingPerspective', async () => {
			renderPopover({
				existingPerspective: {
					id: '1',
					quality: null,
					agreement: null,
					importance: null,
					confidence: null,
					like: 'THUMBS_DOWN',
				},
			});
			await tick();
			const thumbsDown = screen.getByLabelText('Thumbs down');
			expect(thumbsDown.getAttribute('aria-pressed')).toBe('true');
		});

		it('neither thumb pressed when like is null', async () => {
			renderPopover({
				existingPerspective: {
					id: '1',
					quality: null,
					agreement: null,
					importance: null,
					confidence: null,
					like: null,
				},
			});
			await tick();
			expect(screen.getByLabelText('Thumbs up').getAttribute('aria-pressed')).toBe('false');
			expect(screen.getByLabelText('Thumbs down').getAttribute('aria-pressed')).toBe('false');
		});

		it('neither thumb pressed when like is unknown string', async () => {
			renderPopover({
				existingPerspective: {
					id: '1',
					quality: null,
					agreement: null,
					importance: null,
					confidence: null,
					like: 'UNKNOWN_VALUE',
				},
			});
			await tick();
			expect(screen.getByLabelText('Thumbs up').getAttribute('aria-pressed')).toBe('false');
			expect(screen.getByLabelText('Thumbs down').getAttribute('aria-pressed')).toBe('false');
		});
	});

	describe('form submission', () => {
		it('calls createMutation.mutateAsync when submitting in create mode with a rating', async () => {
			renderPopover();
			await tick();
			// Click thumbs up to set at least one field
			await fireEvent.click(screen.getByLabelText('Thumbs up'));
			// Submit
			const submitBtn = screen.getByRole('button', { name: 'Save perspective' });
			await fireEvent.click(submitBtn);
			expect(mocks.mockCreateMutateAsync).toHaveBeenCalled();
		});

		it('calls updateMutation.mutateAsync when submitting in edit mode', async () => {
			renderPopover({
				existingPerspective: {
					id: '5',
					quality: 7500,
					agreement: null,
					importance: null,
					confidence: null,
					like: null,
				},
			});
			await tick();
			const submitBtn = screen.getByRole('button', { name: 'Save perspective' });
			await fireEvent.click(submitBtn);
			expect(mocks.mockUpdateMutateAsync).toHaveBeenCalled();
		});
	});

	// Gap #2 in the UI gap audit: edit mode used to send `x ?? undefined` for
	// every field, so a value the user cleared was dropped from the request
	// entirely and the server read that as "leave unchanged" -- the old value
	// came back on reopen. Edit mode now sends null for a cleared field.
	describe('clearing fields in edit mode', () => {
		it('removing the Quality field sends quality: null, not undefined or the old value', async () => {
			renderPopover({
				existingPerspective: {
					id: '5',
					quality: 7500,
					agreement: 5000,
					importance: null,
					confidence: null,
					like: null,
				},
			});
			await tick();

			await fireEvent.click(screen.getByLabelText('Remove Quality'));
			await fireEvent.click(screen.getByRole('button', { name: 'Save perspective' }));

			const payload = mocks.mockUpdateMutateAsync.mock.calls.at(-1)![0];
			expect(payload.quality).toBeNull();
			// The field the user didn't touch is still sent as its real value, not
			// dropped -- edit mode sends the whole form state every time.
			expect(payload.agreement).toBe(5000);
		});

		it('Cmd/Ctrl+Enter inside the writing area saves; plain Enter does not', async () => {
			renderPopover({
				existingPerspective: {
					id: '5',
					quality: 7500,
					agreement: 5000,
					importance: null,
					confidence: null,
					like: null,
				},
			});
			await tick();
			await showSection('Review');
			const editor = screen.getByLabelText('Comment');
			const before = mocks.mockUpdateMutateAsync.mock.calls.length;

			await fireEvent.keyDown(editor, { key: 'Enter' });
			expect(mocks.mockUpdateMutateAsync.mock.calls.length).toBe(before);

			await fireEvent.keyDown(editor, { key: 'Enter', ctrlKey: true });
			expect(mocks.mockUpdateMutateAsync.mock.calls.length).toBe(before + 1);

			await fireEvent.keyDown(editor, { key: 'Enter', metaKey: true });
			expect(mocks.mockUpdateMutateAsync.mock.calls.length).toBe(before + 2);

			// The editor row may be nested in the form (phones): one keypress is still one save.
			const form = editor.closest('form');
			if (form) {
				const handler = vi.fn();
				document.addEventListener('keydown', handler);
				await fireEvent.keyDown(editor, { key: 'Enter', ctrlKey: true });
				document.removeEventListener('keydown', handler);
				expect(handler).not.toHaveBeenCalled();
				expect(mocks.mockUpdateMutateAsync.mock.calls.length).toBe(before + 3);
			}
		});

		it('clearing the thumb (toggling it off) sends like: null, keeping the untouched rating', async () => {
			renderPopover({
				existingPerspective: {
					id: '5',
					quality: 7500, // kept, so the form still has a non-empty field to submit
					agreement: null,
					importance: null,
					confidence: null,
					like: 'THUMBS_UP',
				},
			});
			await tick();

			await fireEvent.click(screen.getByLabelText('Thumbs up')); // was pressed; this toggles it off
			await fireEvent.click(screen.getByRole('button', { name: 'Save perspective' }));

			const payload = mocks.mockUpdateMutateAsync.mock.calls.at(-1)![0];
			expect(payload.like).toBeNull();
			expect(payload.quality).toBe(7500);
		});

		it('emptying the review sends review: null, not undefined', async () => {
			renderPopover({
				existingPerspective: {
					id: '5',
					quality: 7500,
					agreement: null,
					importance: null,
					confidence: null,
					like: null,
					review: 'This used to say something.',
				},
			});
			await tick();

			await showSection('Review');
			await fireEvent.input(screen.getByLabelText('Comment'), { target: { value: '' } });
			await fireEvent.click(screen.getByRole('button', { name: 'Save perspective' }));

			const payload = mocks.mockUpdateMutateAsync.mock.calls.at(-1)![0];
			expect(payload.review).toBeNull();
		});

		it('removing the last custom field sends customFields: null, not undefined', async () => {
			renderPopover({
				existingPerspective: {
					id: '5',
					quality: 7500,
					agreement: null,
					importance: null,
					confidence: null,
					like: null,
					customFields: { clarity: 8000 },
				},
			});
			await tick();

			await fireEvent.click(screen.getByLabelText('Remove Clarity'));
			await fireEvent.click(screen.getByRole('button', { name: 'Save perspective' }));

			const payload = mocks.mockUpdateMutateAsync.mock.calls.at(-1)![0];
			expect(payload.customFields).toBeNull();
		});

		it('create mode still omits empty fields (sends undefined, not null) — only edit mode clears', async () => {
			renderPopover({ existingPerspective: null });
			await tick();
			await fireEvent.click(screen.getByLabelText('Thumbs up'));
			await fireEvent.click(screen.getByRole('button', { name: 'Save perspective' }));

			const payload = mocks.mockCreateMutateAsync.mock.calls.at(-1)![0];
			expect(payload.review).toBeUndefined();
			expect(payload.customFields).toBeUndefined();
			expect('review' in payload ? payload.review === undefined : true).toBe(true);
		});
	});

	describe('custom fields', () => {
		it('shows the field title-cased but submits customFields with a fully lowercased key', async () => {
			renderPopover({ existingPerspective: null });
			await tick();

			// Type it with a capital — the viewer should title-case, GraphQL should lowercase.
			const search = screen.getByPlaceholderText('Add a field — e.g. clarity');
			await fireEvent.input(search, { target: { value: 'Humor' } });
			await fireEvent.click(screen.getByRole('button', { name: 'Create "Humor"' }));
			await tick();

			// Viewer: title-cased label.
			expect(screen.getByText('Humor')).toBeInTheDocument();

			// Adjust it — the write must flow back to the popover, not stay in RatingInput.
			const bump = screen.getByRole('button', { name: 'Increase Humor' });
			await fireEvent.mouseDown(bump);
			await fireEvent.mouseUp(bump);

			await fireEvent.click(screen.getByRole('button', { name: 'Save perspective' }));

			expect(mocks.mockCreateMutateAsync).toHaveBeenCalled();
			const payload = mocks.mockCreateMutateAsync.mock.calls.at(-1)![0];
			expect(payload.customFields).toBeDefined();
			expect(typeof payload.customFields.humor).toBe('number');
			expect(payload.customFields.humor).toBeGreaterThan(0);
			// Lowercase key only — no "Humor", no "custom:humor".
			expect(Object.keys(payload.customFields)).toEqual(['humor']);
		});

		it('preserves every custom field added before submit', async () => {
			renderPopover({ existingPerspective: null });
			await tick();

			const search = screen.getByPlaceholderText('Add a field — e.g. clarity');

			// Add three custom fields, one after another, WITHOUT submitting.
			for (const name of ['humor', 'wit', 'depthx']) {
				await fireEvent.input(search, { target: { value: name } });
				await fireEvent.click(screen.getByRole('button', { name: `Create "${name}"` }));
				await tick();
			}

			// All three controls are present.
			for (const label of ['Humor', 'Wit', 'Depthx']) {
				expect(screen.getByText(label)).toBeInTheDocument();
			}

			// Give each a distinct value.
			for (const [label, taps] of [
				['Humor', 1],
				['Wit', 2],
				['Depthx', 3],
			] as const) {
				const bump = screen.getByRole('button', { name: `Increase ${label}` });
				for (let i = 0; i < taps; i++) {
					await fireEvent.mouseDown(bump);
					await fireEvent.mouseUp(bump);
				}
			}

			await fireEvent.click(screen.getByRole('button', { name: 'Save perspective' }));

			expect(mocks.mockCreateMutateAsync).toHaveBeenCalled();
			const payload = mocks.mockCreateMutateAsync.mock.calls.at(-1)![0];
			expect(Object.keys(payload.customFields ?? {}).sort()).toEqual(['depthx', 'humor', 'wit']);
			// distinct values, in tap order
			expect(payload.customFields.humor).toBeLessThan(payload.customFields.wit);
			expect(payload.customFields.wit).toBeLessThan(payload.customFields.depthx);
		});

		it('restores a custom field from an existing perspective in edit mode', async () => {
			renderPopover({
				existingPerspective: {
					id: '3',
					quality: null,
					agreement: null,
					importance: null,
					confidence: null,
					like: null,
					customFields: { humor: 8500 },
				},
			});
			await tick();
			expect(screen.getByText('Humor')).toBeInTheDocument();
			expect(screen.getByDisplayValue('8.500')).toBeInTheDocument();
		});
	});

	describe('sections', () => {
		const tab = (name: 'Ratings' | 'Feelings' | 'Review' | 'Sharing') =>
			screen.getByRole('tab', { name: new RegExp(`^${name}`) });

		it('names all four sections and marks the one on screen', async () => {
			renderPopover({ existingPerspective: null });
			await tick();

			expect(screen.getByRole('tablist', { name: 'Perspective sections' })).toBeInTheDocument();
			expect(screen.getAllByRole('tab')).toHaveLength(4);
			expect(tab('Ratings')).toHaveAttribute('aria-selected', 'true');
			for (const name of ['Feelings', 'Review', 'Sharing'] as const) {
				expect(tab(name)).toHaveAttribute('aria-selected', 'false');
			}
		});

		it('shows one panel at a time', async () => {
			renderPopover({ existingPerspective: null });
			await tick();

			expect(screen.getByRole('tabpanel')).toHaveAttribute('aria-labelledby', 'perspective-tab-ratings');
			expect(screen.getByLabelText('Quality rating')).toBeInTheDocument();
			expect(screen.queryByTestId('feelings-panel')).not.toBeInTheDocument();

			await showSection('Feelings');
			const tabpanel = screen.getByRole('tabpanel');
			expect(tabpanel).toHaveAttribute('aria-labelledby', 'perspective-tab-feelings');
			expect(tabpanel).toContainElement(screen.getByTestId('feelings-panel'));
			expect(screen.queryByLabelText('Quality rating')).not.toBeInTheDocument();
		});

		it('summarises every section, so a section can be read without opening it', async () => {
			renderPopover({
				existingPerspective: {
					id: '5',
					quality: 7500,
					agreement: 5000,
					importance: 6000,
					confidence: 8000,
					review: '<p>Worth reading in full.</p>',
					privacy: 'PRIVATE',
					feelings: [{ emoji: '😊', label: 'Happy', intensity: 7000, note: null }],
				},
			});
			await tick();

			expect(tab('Ratings')).toHaveTextContent('4 rated');
			expect(tab('Feelings')).toHaveTextContent('1 added');
			expect(tab('Review')).toHaveTextContent('22 chars');
			expect(tab('Sharing')).toHaveTextContent('Private');
		});

		it('says a section is empty rather than leaving its line blank', async () => {
			renderPopover({ existingPerspective: null });
			await tick();

			expect(tab('Ratings')).toHaveTextContent('nothing yet');
			expect(tab('Feelings')).toHaveTextContent('nothing yet');
			expect(tab('Review')).toHaveTextContent('nothing yet');
			expect(tab('Sharing')).toHaveTextContent('Public');
		});

		it('moves between sections with the arrow keys, Home and End', async () => {
			renderPopover({ existingPerspective: null });
			await tick();

			await fireEvent.keyDown(tab('Ratings'), { key: 'ArrowDown' });
			expect(tab('Feelings')).toHaveAttribute('aria-selected', 'true');
			expect(screen.getByTestId('feelings-panel')).toBeInTheDocument();

			await fireEvent.keyDown(tab('Feelings'), { key: 'End' });
			expect(tab('Sharing')).toHaveAttribute('aria-selected', 'true');

			await fireEvent.keyDown(tab('Sharing'), { key: 'Home' });
			expect(tab('Ratings')).toHaveAttribute('aria-selected', 'true');
			expect(screen.getByLabelText('Quality rating')).toBeInTheDocument();
		});

		it('keeps the saved feelings in the Feelings panel', async () => {
			renderPopover({
				existingPerspective: {
					id: '4',
					quality: null,
					agreement: null,
					importance: null,
					confidence: null,
					like: null,
					feelings: [{ emoji: '😊', label: 'Happy', intensity: 7000, note: null }],
				},
			});
			await tick();
			await showSection('Feelings');

			const panel = screen.getByTestId('feelings-panel');
			expect(panel).toContainElement(screen.getByRole('button', { name: 'Remove Happy' }));
			expect(panel).toContainElement(screen.getByPlaceholderText(/Search more feelings/));
		});
	});

	describe('about hint', () => {
		it('opens on click, so it is reachable without a pointer that hovers', async () => {
			renderPopover({ existingPerspective: null });
			await tick();
			const button = screen.getByLabelText('About perspectives');
			const tip = screen.getByText('Add as much or as little as you like');
			expect(button).toHaveAttribute('aria-expanded', 'false');
			expect(tip.className.split(' ')).not.toContain('opacity-100');

			await fireEvent.click(button);
			expect(button).toHaveAttribute('aria-expanded', 'true');
			expect(tip.className.split(' ')).toContain('opacity-100');

			await fireEvent.click(button);
			expect(button).toHaveAttribute('aria-expanded', 'false');
		});
	});

	describe('Save button state', () => {
		const hint = () => screen.queryByText('Add a rating, a feeling or a comment to save');

		it('stays off with a hint until the form holds something to save', async () => {
			renderPopover({ existingPerspective: null });
			await tick();
			const save = screen.getByRole('button', { name: 'Save perspective' });
			expect(save).toBeDisabled();
			expect(hint()).toBeInTheDocument();

			await fireEvent.click(screen.getByLabelText('Thumbs up'));
			expect(save).toBeEnabled();
			expect(hint()).not.toBeInTheDocument();
		});

		it('counts a typed rating as content, and clearing it turns Save off again', async () => {
			renderPopover({ existingPerspective: null });
			await tick();
			const save = screen.getByRole('button', { name: 'Save perspective' });
			await fireEvent.change(screen.getByLabelText('Quality rating'), { target: { value: '8' } });
			expect(save).toBeEnabled();

			await fireEvent.click(screen.getByLabelText('Remove Quality'));
			expect(save).toBeDisabled();
		});
	});

	describe('accessibility', () => {
		it('dialog is accessible with proper roles', async () => {
			renderPopover();
			await tick();
			const buttons = screen.getAllByRole('button');
			expect(buttons.length).toBeGreaterThan(0);
		});

		it('rating inputs have proper aria-labels', async () => {
			renderPopover();
			await tick();
			expect(screen.getByLabelText(/Quality rating/)).toBeInTheDocument();
			expect(screen.getByLabelText(/Agreement rating/)).toBeInTheDocument();
		});

		it('all action buttons are present and accessible', async () => {
			renderPopover({ existingPerspective: null });
			await tick();
			expect(screen.getByRole('button', { name: 'Cancel' })).toBeInTheDocument();
			expect(screen.getByRole('button', { name: 'Save perspective' })).toBeInTheDocument();
		});
	});

	describe('privacy toggle', () => {
		it('submits privacy PUBLIC by default', async () => {
			renderPopover();
			await tick();
			await fireEvent.click(screen.getByLabelText('Thumbs up'));
			await fireEvent.click(screen.getByRole('button', { name: 'Save perspective' }));
			expect(mocks.mockCreateMutateAsync).toHaveBeenCalled();
			const payload = mocks.mockCreateMutateAsync.mock.calls.at(-1)![0];
			expect(payload.privacy).toBe('PUBLIC');
		});

		it('submits privacy PRIVATE when the toggle is on', async () => {
			renderPopover();
			await tick();
			await fireEvent.click(screen.getByLabelText('Thumbs up'));
			await showSection('Sharing');
			await fireEvent.click(screen.getByRole('switch', { name: /private/i }));
			await fireEvent.click(screen.getByRole('button', { name: 'Save perspective' }));
			expect(mocks.mockCreateMutateAsync).toHaveBeenCalled();
			const payload = mocks.mockCreateMutateAsync.mock.calls.at(-1)![0];
			expect(payload.privacy).toBe('PRIVATE');
		});

		it('initialises the toggle from an existing private perspective in edit mode', async () => {
			renderPopover({
				existingPerspective: {
					id: '5',
					privacy: 'PRIVATE',
					quality: 7500,
					agreement: 5000,
					importance: 6000,
					confidence: 8000,
					like: null,
				},
			});
			await tick();
			await showSection('Sharing');
			expect(screen.getByRole('switch', { name: /private/i })).toBeChecked();
		});
	});

	describe('draft persistence', () => {
		it('typing triggers a debounced saveDraft call', async () => {
			vi.useFakeTimers();
			try {
				renderPopover();
				await tick();

				await showSection('Review');
				const editor = screen.getByLabelText('Comment');
				await fireEvent.input(editor, { target: { value: '<p>hello</p>' } });

				expect(mocks.mockSaveDraft).not.toHaveBeenCalled();
				await vi.advanceTimersByTimeAsync(1000);
				expect(mocks.mockSaveDraft).toHaveBeenCalledWith('draft:1:42', '<p>hello</p>', '');
			} finally {
				vi.useRealTimers();
			}
		});

		it('says where the draft is kept once it is stored, and clears the note on the next keystroke', async () => {
			vi.useFakeTimers();
			try {
				mocks.mockSaveDraft.mockReturnValue(true);
				renderPopover();
				await tick();
				await showSection('Review');
				const editor = screen.getByLabelText('Comment');
				await fireEvent.input(editor, { target: { value: '<p>hello</p>' } });
				expect(screen.getByTestId('editor-status').textContent).toBe('');
				await vi.advanceTimersByTimeAsync(1000);
				expect(screen.getByTestId('editor-status')).toHaveTextContent('Draft saved on this device');
				await fireEvent.input(editor, { target: { value: '<p>hello again</p>' } });
				expect(screen.getByTestId('editor-status').textContent).toBe('');
			} finally {
				vi.useRealTimers();
			}
		});

		it('does not claim the draft was saved when the browser refused to store it', async () => {
			vi.useFakeTimers();
			try {
				mocks.mockSaveDraft.mockReturnValue(false);
				renderPopover();
				await tick();
				await showSection('Review');
				await fireEvent.input(screen.getByLabelText('Comment'), { target: { value: '<p>hello</p>' } });
				await vi.advanceTimersByTimeAsync(1000);
				expect(mocks.mockSaveDraft).toHaveBeenCalled();
				expect(screen.getByTestId('editor-status').textContent).toBe('');
			} finally {
				vi.useRealTimers();
			}
		});

		it('pagehide writes the pending draft at once (reload or tab close inside the debounce window)', async () => {
			vi.useFakeTimers();
			try {
				renderPopover();
				await tick();
				await showSection('Review');
				await fireEvent.input(screen.getByLabelText('Comment'), { target: { value: '<p>quick</p>' } });
				expect(mocks.mockSaveDraft).not.toHaveBeenCalled();
				window.dispatchEvent(new Event('pagehide'));
				expect(mocks.mockSaveDraft).toHaveBeenCalledWith('draft:1:42', '<p>quick</p>', '');
			} finally {
				vi.useRealTimers();
			}
		});

		it('backgrounding the page (visibility hidden) writes the pending draft; becoming visible does not', async () => {
			vi.useFakeTimers();
			try {
				renderPopover();
				await tick();
				await showSection('Review');
				await fireEvent.input(screen.getByLabelText('Comment'), { target: { value: '<p>away</p>' } });
				const vis = vi.spyOn(document, 'visibilityState', 'get');
				vis.mockReturnValue('visible');
				document.dispatchEvent(new Event('visibilitychange'));
				expect(mocks.mockSaveDraft).not.toHaveBeenCalled();
				vis.mockReturnValue('hidden');
				document.dispatchEvent(new Event('visibilitychange'));
				expect(mocks.mockSaveDraft).toHaveBeenCalledWith('draft:1:42', '<p>away</p>', '');
				vis.mockRestore();
			} finally {
				vi.useRealTimers();
			}
		});

		it('reopening with an existing draft shows the restore banner and populates the editor', async () => {
			mocks.mockLoadDraft.mockReturnValue('<p>draft content</p>');
			renderPopover();
			await tick();

			await showSection('Review');
			expect(screen.getByText('Restored unsaved draft')).toBeInTheDocument();
			expect(screen.getByLabelText('Comment')).toHaveValue('<p>draft content</p>');
		});

		it('does not show the restore banner when no draft exists', async () => {
			mocks.mockLoadDraft.mockReturnValue(null);
			renderPopover();
			await tick();
			await showSection('Review');

			expect(screen.queryByText('Restored unsaved draft')).not.toBeInTheDocument();
		});

		it('successful create clears the draft', async () => {
			renderPopover({ existingPerspective: null });
			await tick();
			await fireEvent.click(screen.getByLabelText('Thumbs up'));
			await fireEvent.click(screen.getByRole('button', { name: 'Save perspective' }));

			expect(mocks.mockCreateMutateAsync).toHaveBeenCalled();
			await flushPromises();
			expect(mocks.mockClearDraft).toHaveBeenCalledWith('draft:1:42');
		});

		it('successful update clears the draft', async () => {
			renderPopover({
				existingPerspective: {
					id: '5',
					quality: 7500,
					agreement: null,
					importance: null,
					confidence: null,
					like: null,
				},
			});
			await tick();
			await fireEvent.click(screen.getByRole('button', { name: 'Save perspective' }));

			expect(mocks.mockUpdateMutateAsync).toHaveBeenCalled();
			await flushPromises();
			expect(mocks.mockClearDraft).toHaveBeenCalledWith('draft:1:42');
		});
	});

	describe('image-only reviews', () => {
		const imageOnly = '<p><img src="https://example.com/a.png"></p>';

		it('saves an image-only review alongside a rating instead of dropping it', async () => {
			renderPopover({ existingPerspective: null });
			await tick();
			await fireEvent.click(screen.getByLabelText('Thumbs up'));
			await showSection('Review');
			await fireEvent.input(screen.getByLabelText('Comment'), { target: { value: imageOnly } });
			await fireEvent.click(screen.getByRole('button', { name: 'Save perspective' }));

			expect(mocks.mockCreateMutateAsync).toHaveBeenCalled();
			const payload = mocks.mockCreateMutateAsync.mock.calls.at(-1)![0];
			expect(payload.review).toContain('<img');
		});

		it('counts an image-only review as content, so it can be saved on its own', async () => {
			renderPopover({ existingPerspective: null });
			await tick();
			await showSection('Review');
			await fireEvent.input(screen.getByLabelText('Comment'), { target: { value: imageOnly } });
			await fireEvent.click(screen.getByRole('button', { name: 'Save perspective' }));

			expect(mocks.mockCreateMutateAsync).toHaveBeenCalled();
		});
	});

	describe('draft lifecycle', () => {
		it('a pending debounced draft save cannot resurrect the draft after a successful save', async () => {
			vi.useFakeTimers();
			try {
				renderPopover({ existingPerspective: null });
				await tick();
				await fireEvent.click(screen.getByLabelText('Thumbs up'));
				await showSection('Review');
				await fireEvent.input(screen.getByLabelText('Comment'), { target: { value: '<p>typed</p>' } });
				await fireEvent.click(screen.getByRole('button', { name: 'Save perspective' }));
				await vi.advanceTimersByTimeAsync(0);
				expect(mocks.mockClearDraft).toHaveBeenCalledWith('draft:1:42');
				// Submit flushed the pending draft once; the cancelled debounce timer
				// must not write a second time after the clear.
				expect(mocks.mockSaveDraft).toHaveBeenCalledTimes(1);

				await vi.advanceTimersByTimeAsync(1500);
				expect(mocks.mockSaveDraft).toHaveBeenCalledTimes(1);
			} finally {
				vi.useRealTimers();
			}
		});

		it('flushes a pending draft save immediately when the popover unmounts', async () => {
			vi.useFakeTimers();
			try {
				const { unmount } = renderPopover({ existingPerspective: null });
				await tick();
				await showSection('Review');
				await fireEvent.input(screen.getByLabelText('Comment'), { target: { value: '<p>almost lost</p>' } });
				expect(mocks.mockSaveDraft).not.toHaveBeenCalled();

				unmount();
				expect(mocks.mockSaveDraft).toHaveBeenCalledWith('draft:1:42', '<p>almost lost</p>', '');
				await vi.advanceTimersByTimeAsync(1500);
				expect(mocks.mockSaveDraft).toHaveBeenCalledTimes(1);
			} finally {
				vi.useRealTimers();
			}
		});

		it('keys drafts to the server review they were started from', async () => {
			vi.useFakeTimers();
			try {
				renderPopover({
					existingPerspective: {
						id: '5',
						quality: 7500,
						agreement: null,
						importance: null,
						confidence: null,
						like: null,
						review: '<p>server copy</p>',
					},
				});
				await tick();
				expect(mocks.mockLoadDraft).toHaveBeenCalledWith('draft:1:42', '<p>server copy</p>');

				await showSection('Review');
				await fireEvent.input(screen.getByLabelText('Comment'), { target: { value: '<p>edited</p>' } });
				await vi.advanceTimersByTimeAsync(1000);
				expect(mocks.mockSaveDraft).toHaveBeenCalledWith('draft:1:42', '<p>edited</p>', '<p>server copy</p>');
			} finally {
				vi.useRealTimers();
			}
		});

		it('"Discard draft" reverts to the saved review and deletes the stored draft', async () => {
			mocks.mockLoadDraft.mockReturnValue('<p>stale draft</p>');
			renderPopover({
				existingPerspective: {
					id: '5',
					quality: 7500,
					agreement: null,
					importance: null,
					confidence: null,
					like: null,
					review: '<p>saved copy</p>',
				},
			});
			await tick();
			await showSection('Review');
			expect(screen.getByLabelText('Comment')).toHaveValue('<p>stale draft</p>');

			await fireEvent.click(screen.getByRole('button', { name: 'Discard draft' }));

			expect(mocks.mockClearDraft).toHaveBeenCalledWith('draft:1:42');
			expect(screen.getByLabelText('Comment')).toHaveValue('<p>saved copy</p>');
			expect(screen.queryByText('Restored unsaved draft')).not.toBeInTheDocument();
		});
	});
	describe('deleting a perspective', () => {
		const own: PerspectiveItem = {
			id: '7',
			userID: '42',
			contentID: '1',
			quality: 5000,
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

		// Ownership alone decides — privacy never grants or removes the option.
		// 'SHARED' isn't a real privacy value yet; it stands in for any future one.
		it.each(['PUBLIC', 'PRIVATE', 'SHARED'])("offers delete on the user's own %s perspective", async (privacy) => {
			renderPopover({ existingPerspective: { ...own, privacy }, userId: 42 });
			await tick();
			expect(screen.getByRole('button', { name: 'Delete perspective' })).toBeInTheDocument();
		});

		it.each(['PUBLIC', 'PRIVATE', 'SHARED'])(
			"never shows delete for another user's %s perspective",
			async (privacy) => {
				renderPopover({ existingPerspective: { ...own, userID: '99', privacy }, userId: 42 });
				await tick();
				expect(screen.queryByRole('button', { name: 'Delete perspective' })).not.toBeInTheDocument();
				expect(screen.queryByRole('button', { name: 'Delete' })).not.toBeInTheDocument();
			},
		);

		it('never shows delete when the owner is unknown or the viewer is signed out', async () => {
			const { unmount } = renderPopover({ existingPerspective: { ...own, userID: undefined }, userId: 42 });
			await tick();
			expect(screen.queryByRole('button', { name: 'Delete perspective' })).not.toBeInTheDocument();
			unmount();

			renderPopover({ existingPerspective: { ...own, userID: '0' }, userId: 0 });
			await tick();
			expect(screen.queryByRole('button', { name: 'Delete perspective' })).not.toBeInTheDocument();
		});

		it('never shows delete when creating a new perspective', async () => {
			renderPopover({ existingPerspective: null, userId: 42 });
			await tick();
			expect(screen.queryByRole('button', { name: 'Delete perspective' })).not.toBeInTheDocument();
		});

		it('asks for confirmation before deleting, and "Keep it" backs out', async () => {
			renderPopover({ existingPerspective: own, userId: 42 });
			await tick();

			await fireEvent.click(screen.getByRole('button', { name: 'Delete perspective' }));
			expect(screen.getByText("Delete this perspective? This can't be undone.")).toBeInTheDocument();
			expect(mocks.mockDeleteMutate).not.toHaveBeenCalled();

			await fireEvent.click(screen.getByRole('button', { name: 'Keep it' }));
			expect(screen.queryByText("Delete this perspective? This can't be undone.")).not.toBeInTheDocument();
			expect(mocks.mockDeleteMutate).not.toHaveBeenCalled();
			expect(mocks.mockOnClose).not.toHaveBeenCalled();
		});

		it('confirming deletes by id, clears the draft and closes', async () => {
			const onSuccess = vi.fn();
			render(PerspectivePopover, {
				props: {
					contentId: 1,
					contentName: 'Test Content',
					userId: 42,
					open: true,
					onClose: mocks.mockOnClose,
					onSuccess,
					existingPerspective: own,
				},
			});
			await tick();

			await fireEvent.click(screen.getByRole('button', { name: 'Delete perspective' }));
			await fireEvent.click(screen.getByRole('button', { name: 'Delete' }));

			expect(mocks.mockDeleteMutate).toHaveBeenCalledTimes(1);
			const [input, opts] = mocks.mockDeleteMutate.mock.calls[0];
			expect(input).toEqual({ id: '7', contentID: '1' });

			opts.onSuccess();
			expect(mocks.mockClearDraft).toHaveBeenCalledWith('draft:1:42');
			expect(mocks.mockOnClose).toHaveBeenCalled();
			// onSuccess means "created/updated" to callers (e.g. onboarding progress).
			expect(onSuccess).not.toHaveBeenCalled();
		});
	});

	describe('optimistic close and async save', () => {
		const existing = {
			id: '5',
			quality: 7500,
			agreement: null,
			importance: null,
			confidence: null,
			like: null,
		};

		function deferred() {
			let resolve!: (v?: unknown) => void;
			let reject!: (e?: unknown) => void;
			const promise = new Promise((res, rej) => {
				resolve = res;
				reject = rej;
			});
			return { promise, resolve, reject };
		}

		function renderWithSuccess(existingPerspective: any) {
			const onSuccess = vi.fn();
			render(PerspectivePopover, {
				props: {
					contentId: 1,
					contentName: 'Test Content',
					userId: 42,
					open: true,
					onClose: mocks.mockOnClose,
					onSuccess,
					existingPerspective,
				},
			});
			return onSuccess;
		}

		it('create: closes before the server replies, then clears the draft and calls onSuccess on resolve', async () => {
			const d = deferred();
			mocks.mockCreateMutateAsync.mockReturnValue(d.promise);
			const onSuccess = renderWithSuccess(null);
			await tick();
			await fireEvent.click(screen.getByLabelText('Thumbs up'));
			await fireEvent.click(screen.getByRole('button', { name: 'Save perspective' }));

			expect(mocks.mockOnClose).toHaveBeenCalledTimes(1);
			expect(mocks.mockClearDraft).not.toHaveBeenCalled();
			expect(onSuccess).not.toHaveBeenCalled();

			d.resolve({});
			await flushPromises();
			expect(mocks.mockClearDraft).toHaveBeenCalledWith('draft:1:42');
			expect(onSuccess).toHaveBeenCalledTimes(1);
		});

		it('update: closes before the server replies, then clears the draft and calls onSuccess on resolve', async () => {
			const d = deferred();
			mocks.mockUpdateMutateAsync.mockReturnValue(d.promise);
			const onSuccess = renderWithSuccess(existing);
			await tick();
			await fireEvent.click(screen.getByRole('button', { name: 'Save perspective' }));

			expect(mocks.mockOnClose).toHaveBeenCalledTimes(1);
			expect(mocks.mockClearDraft).not.toHaveBeenCalled();
			expect(onSuccess).not.toHaveBeenCalled();

			d.resolve({});
			await flushPromises();
			expect(mocks.mockClearDraft).toHaveBeenCalledWith('draft:1:42');
			expect(onSuccess).toHaveBeenCalledTimes(1);
		});

		it('create rejection keeps the draft and skips onSuccess (rejection is swallowed)', async () => {
			mocks.mockCreateMutateAsync.mockRejectedValue(new Error('boom'));
			const onSuccess = renderWithSuccess(null);
			await tick();
			await fireEvent.click(screen.getByLabelText('Thumbs up'));
			await fireEvent.click(screen.getByRole('button', { name: 'Save perspective' }));
			await flushPromises();

			expect(mocks.mockOnClose).toHaveBeenCalledTimes(1);
			expect(mocks.mockClearDraft).not.toHaveBeenCalled();
			expect(onSuccess).not.toHaveBeenCalled();
		});

		it('update rejection keeps the draft and skips onSuccess', async () => {
			mocks.mockUpdateMutateAsync.mockRejectedValue(new Error('boom'));
			const onSuccess = renderWithSuccess(existing);
			await tick();
			await fireEvent.click(screen.getByRole('button', { name: 'Save perspective' }));
			await flushPromises();

			expect(mocks.mockOnClose).toHaveBeenCalledTimes(1);
			expect(mocks.mockClearDraft).not.toHaveBeenCalled();
			expect(onSuccess).not.toHaveBeenCalled();
		});

		it('flushes the latest typed review to the draft on submit, inside the debounce window', async () => {
			vi.useFakeTimers();
			try {
				mocks.mockCreateMutateAsync.mockReturnValue(new Promise(() => {})); // never settles
				renderPopover({ existingPerspective: null });
				await tick();
				await fireEvent.click(screen.getByLabelText('Thumbs up'));
				await showSection('Review');
				await fireEvent.input(screen.getByLabelText('Comment'), { target: { value: '<p>latest</p>' } });
				expect(mocks.mockSaveDraft).not.toHaveBeenCalled();

				await fireEvent.click(screen.getByRole('button', { name: 'Save perspective' }));

				expect(mocks.mockSaveDraft).toHaveBeenCalledWith('draft:1:42', '<p>latest</p>', '');
				expect(mocks.mockOnClose).toHaveBeenCalled();
			} finally {
				vi.useRealTimers();
			}
		});

		describe('placeholder (optimistic) id', () => {
			const optimistic = { ...existing, id: 'optimistic-1700000000000', userID: '42', contentID: '1' };
			const info = 'Still saving your perspective — try again in a moment';

			it('submit shows an info toast and neither mutates nor closes', async () => {
				renderPopover({ existingPerspective: optimistic });
				await tick();
				await fireEvent.click(screen.getByRole('button', { name: 'Save perspective' }));

				expect(toast.info).toHaveBeenCalledWith(info);
				expect(mocks.mockUpdateMutateAsync).not.toHaveBeenCalled();
				expect(mocks.mockCreateMutateAsync).not.toHaveBeenCalled();
				expect(mocks.mockOnClose).not.toHaveBeenCalled();
			});

			it('delete shows an info toast and does not call the delete mutation', async () => {
				renderPopover({ existingPerspective: optimistic, userId: 42 });
				await tick();
				await fireEvent.click(screen.getByRole('button', { name: 'Delete perspective' }));
				await fireEvent.click(screen.getByRole('button', { name: 'Delete' }));

				expect(toast.info).toHaveBeenCalledWith(info);
				expect(mocks.mockDeleteMutate).not.toHaveBeenCalled();
				expect(mocks.mockOnClose).not.toHaveBeenCalled();
			});

			it('a real numeric id is not blocked', async () => {
				renderPopover({ existingPerspective: existing });
				await tick();
				await fireEvent.click(screen.getByRole('button', { name: 'Save perspective' }));
				expect(toast.info).not.toHaveBeenCalled();
				expect(mocks.mockUpdateMutateAsync).toHaveBeenCalledTimes(1);
			});
		});

		describe('offline save', () => {
			const offlineMsg = "You're offline. This will save when you reconnect.";
			const setOnline = (value: boolean) => vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(value);

			it('tells the person the save is waiting for a connection, and still submits', async () => {
				const online = setOnline(false);
				renderPopover({ existingPerspective: existing });
				await tick();
				await fireEvent.click(screen.getByRole('button', { name: 'Save perspective' }));
				expect(toast.info).toHaveBeenCalledWith(offlineMsg, { duration: 6000 });
				expect(mocks.mockUpdateMutateAsync).toHaveBeenCalledTimes(1);
				online.mockRestore();
			});

			it('says nothing while online', async () => {
				const online = setOnline(true);
				renderPopover({ existingPerspective: existing });
				await tick();
				await fireEvent.click(screen.getByRole('button', { name: 'Save perspective' }));
				expect(toast.info).not.toHaveBeenCalled();
				online.mockRestore();
			});
		});
	});

	describe('expanding the comment editor in place', () => {
		it('starts collapsed', async () => {
			renderPopover();
			await tick();

			await showSection('Review');
			expect(screen.getByLabelText('Comment')).toHaveAttribute('data-expanded', 'false');
			expect(screen.getByRole('button', { name: 'Expand comment' })).toBeInTheDocument();
		});

		it('expand grows the editor and collapse returns it, in the same dialog', async () => {
			renderPopover();
			await tick();

			await showSection('Review');
			await fireEvent.click(screen.getByRole('button', { name: 'Expand comment' }));
			expect(screen.getByLabelText('Comment')).toHaveAttribute('data-expanded', 'true');
			expect(screen.getByRole('button', { name: 'Save perspective' })).toBeInTheDocument();

			await fireEvent.click(screen.getByRole('button', { name: 'Collapse comment' }));
			expect(screen.getByLabelText('Comment')).toHaveAttribute('data-expanded', 'false');
			expect(mocks.mockOnClose).not.toHaveBeenCalled();
		});

		it('keeps typed text across expand and collapse (single editor, no sync step)', async () => {
			renderPopover();
			await tick();

			await showSection('Review');
			await fireEvent.input(screen.getByLabelText('Comment'), { target: { value: '<p>draft</p>' } });
			await fireEvent.click(screen.getByRole('button', { name: 'Expand comment' }));
			expect(screen.getByLabelText('Comment')).toHaveValue('<p>draft</p>');
			await fireEvent.click(screen.getByRole('button', { name: 'Collapse comment' }));
			expect(screen.getByLabelText('Comment')).toHaveValue('<p>draft</p>');
		});
	});
});

describe('PerspectivePopover: mark an open todo done after a save', () => {
	const openTodo = (id: string, key: string, status = 'NOT_STARTED') => ({
		id,
		action: { id: '1', key, label: key, description: '', typicalSequence: 1, isPreset: true },
		status,
	});

	/** Create a perspective with a thumbs-up, the smallest valid save. */
	async function saveNewPerspective() {
		renderPopover({ existingPerspective: null });
		await tick();
		await fireEvent.click(screen.getByLabelText('Thumbs up'));
		await fireEvent.click(screen.getByRole('button', { name: 'Save perspective' }));
		await flushPromises();
	}

	beforeEach(() => {
		vi.clearAllMocks();
		mocks.mockCreateMutateAsync.mockReset();
		mocks.mockCreateMutateAsync.mockResolvedValue({});
		mocks.mockFetchTodos.mockReset();
		mocks.mockFetchTodos.mockResolvedValue([]);
		mocks.mockUpdateTodoMutateAsync.mockReset();
		mocks.mockUpdateTodoMutateAsync.mockResolvedValue({});
		mocks.mockToastWithAction.mockClear();
	});

	it('does not look up todos when the popover opens', async () => {
		renderPopover({ existingPerspective: null });
		await tick();
		expect(mocks.mockFetchTodos).not.toHaveBeenCalled();
	});

	it('looks up the open todos for this user and content only after a successful save', async () => {
		await saveNewPerspective();
		expect(mocks.mockFetchTodos).toHaveBeenCalledTimes(1);
		expect(mocks.mockFetchTodos).toHaveBeenCalledWith({
			first: 50,
			filter: { userId: 42, contentId: 1, status: ['NOT_STARTED', 'IN_PROGRESS'] },
		});
	});

	it('offers "Mark this Todo done?" with Done + 100% as the default and Done, keep % as the other choice', async () => {
		mocks.mockFetchTodos.mockResolvedValue([openTodo('5', 'consume')]);
		await saveNewPerspective();

		expect(mocks.mockToastWithAction).toHaveBeenCalledTimes(1);
		const [message, action, opts] = mocks.mockToastWithAction.mock.calls[0];
		expect(message).toBe('Mark this Todo done?');
		expect(action.label).toBe('Done + 100%');
		expect(opts.secondary.label).toBe('Done, keep %');

		expect(mocks.mockUpdateTodoMutateAsync).not.toHaveBeenCalled();
		action.onClick();
		expect(mocks.mockUpdateTodoMutateAsync).toHaveBeenCalledWith({
			id: 5,
			status: 'DONE',
			percentComplete: 100,
			endDate: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
		});
	});

	it('"Done, keep %" marks the todo done without touching its percent', async () => {
		mocks.mockFetchTodos.mockResolvedValue([openTodo('5', 'consume')]);
		await saveNewPerspective();

		const [, , opts] = mocks.mockToastWithAction.mock.calls[0];
		opts.secondary.onClick();
		const sent = (mocks.mockUpdateTodoMutateAsync.mock.calls[0] as unknown[])[0];
		expect(sent).toMatchObject({ id: 5, status: 'DONE' });
		expect(sent).not.toHaveProperty('percentComplete');
	});

	it('also offers it for an open review todo', async () => {
		mocks.mockFetchTodos.mockResolvedValue([openTodo('8', 'review', 'IN_PROGRESS')]);
		await saveNewPerspective();
		expect(mocks.mockToastWithAction).toHaveBeenCalledWith(
			'Mark this Todo done?',
			expect.anything(),
			expect.anything(),
		);
	});

	it('shows no prompt when the open todos are other actions', async () => {
		mocks.mockFetchTodos.mockResolvedValue([openTodo('9', 'research')]);
		await saveNewPerspective();
		expect(mocks.mockToastWithAction).not.toHaveBeenCalled();
	});

	it('shows no prompt and keeps the save when the todo lookup fails', async () => {
		mocks.mockFetchTodos.mockRejectedValue(new Error('network'));
		await saveNewPerspective();
		expect(mocks.mockToastWithAction).not.toHaveBeenCalled();
		expect(mocks.mockClearDraft).toHaveBeenCalledWith('draft:1:42');
	});

	it('does not look up todos when the save itself fails', async () => {
		mocks.mockCreateMutateAsync.mockReset();
		mocks.mockCreateMutateAsync.mockRejectedValue(new Error('server'));
		await saveNewPerspective();
		expect(mocks.mockFetchTodos).not.toHaveBeenCalled();
		expect(mocks.mockToastWithAction).not.toHaveBeenCalled();
	});
});

describe('PerspectivePopover mobile layout', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		mocks.mockLoadDraft.mockReturnValue(null);
		vi.stubGlobal(
			'matchMedia',
			vi.fn((query: string) => ({
				matches: query.includes('max-width: 639px'),
				media: query,
				addEventListener: vi.fn(),
				removeEventListener: vi.fn(),
				addListener: vi.fn(),
				removeListener: vi.fn(),
				dispatchEvent: vi.fn(),
			})),
		);
	});

	afterEach(() => {
		vi.unstubAllGlobals();
	});

	it('keeps the Overall/comment row inside the scrolling form so a tall editor cannot push Save out of view', () => {
		renderPopover();
		const form = screen.getByText('Overall').closest('form');
		expect(form).not.toBeNull();
		expect(form?.contains(screen.getByRole('button', { name: /save perspective/i }))).toBe(true);
		// The scroll area (not a pinned row) is what grows; the action bar stays a sibling below it.
		const scroller = screen.getByText('Overall').closest('.overflow-y-auto');
		expect(scroller).not.toBeNull();
		expect(scroller?.contains(screen.getByRole('button', { name: /save perspective/i }))).toBe(false);
	});

	// The sheet is a history entry: Back closes it instead of leaving the page.
	describe('sheet as a history entry', () => {
		let push: ReturnType<typeof vi.spyOn>;
		let back: ReturnType<typeof vi.spyOn>;

		beforeEach(() => {
			push = vi.spyOn(window.history, 'pushState');
			back = vi.spyOn(window.history, 'back').mockImplementation(() => {});
		});

		afterEach(() => {
			push.mockRestore();
			back.mockRestore();
		});

		it('open on a phone: pushes one history entry', async () => {
			renderPopover({ open: true });
			await tick();

			expect(push).toHaveBeenCalledTimes(1);
		});

		it('Back while open: the sheet closes through onClose and no second history step is taken', async () => {
			renderPopover({ open: true });
			await tick();

			window.dispatchEvent(new PopStateEvent('popstate'));
			await tick();

			expect(mocks.mockOnClose).toHaveBeenCalledTimes(1);
			expect(back).not.toHaveBeenCalled();
		});

		it('closed by the parent (Cancel, Save, swipe): the pushed entry is removed with history.back', async () => {
			const { rerender } = renderPopover({ open: true });
			await tick();

			await rerender({ open: false, onClose: mocks.mockOnClose });
			await tick();

			expect(back).toHaveBeenCalledTimes(1);
			expect(mocks.mockOnClose).not.toHaveBeenCalled();
		});

		it('closed by the parent after a navigation pushed its own entry: the top entry is not popped', async () => {
			const { rerender } = renderPopover({ open: true });
			await tick();

			// Top entry no longer carries the sheet marker, so history.back would undo the navigation.
			window.history.replaceState({}, '');
			await rerender({ open: false, onClose: mocks.mockOnClose });
			await tick();

			expect(back).not.toHaveBeenCalled();
		});

		it('desktop dialog: no history entry is added', async () => {
			vi.stubGlobal(
				'matchMedia',
				vi.fn((query: string) => ({
					matches: false,
					media: query,
					addEventListener: vi.fn(),
					removeEventListener: vi.fn(),
					addListener: vi.fn(),
					removeListener: vi.fn(),
					dispatchEvent: vi.fn(),
				})),
			);
			renderPopover({ open: true });
			await tick();

			expect(push).not.toHaveBeenCalled();
		});
	});
});

describe("PerspectivePopover read-only (someone else's perspective)", () => {
	const theirs = {
		id: '9',
		userID: '42',
		quality: 9000,
		like: 'THUMBS_UP',
		review: '<p>Worth reading in full.</p>',
		description: 'And a longer note.',
		customFields: { clarity: 6500 },
		feelings: [{ emoji: '😄', label: 'Happy', intensity: 8000, note: 'made my day' }],
	};
	const open = () => renderPopover({ existingPerspective: theirs, readOnly: true, byline: 'ada' });

	beforeEach(() => {
		vi.clearAllMocks();
		mocks.mockLoadDraft.mockReturnValue('<p>MY OWN DRAFT</p>');
	});

	it('shows their ratings, feelings and full text, never the viewer draft', async () => {
		open();
		await tick();
		const dialog = screen.getByRole('dialog', { name: 'Perspective' });
		expect(dialog).toHaveTextContent('ada');
		expect(screen.getByRole('spinbutton', { name: 'Quality rating' })).toHaveValue(9);
		expect(screen.getByRole('spinbutton', { name: 'Clarity rating' })).toHaveValue(6.5);

		await showSection('Review');
		expect(dialog).toHaveTextContent('Worth reading in full.');
		expect(dialog).toHaveTextContent('And a longer note.');

		await showSection('Feelings');
		expect(dialog).toHaveTextContent('made my day');
		expect(screen.getByRole('spinbutton', { name: 'Intensity rating' })).toHaveValue(8);

		expect(screen.queryByText('MY OWN DRAFT')).toBeNull();
		expect(mocks.mockLoadDraft).not.toHaveBeenCalled();
	});

	it('locks every control and offers only Close, even to a matching user id', async () => {
		open();
		await tick();
		expect(screen.queryByRole('button', { name: /save|delete|cancel|remove|increase|decrease|clear/i })).toBeNull();
		expect(screen.queryByRole('switch')).toBeNull();
		expect(screen.queryByPlaceholderText(/add a field|search more feelings/i)).toBeNull();
		expect(screen.getByRole('spinbutton', { name: 'Quality rating' })).toBeDisabled();
		expect(screen.getByRole('button', { name: 'Thumbs down' })).toBeDisabled();

		await showSection('Feelings');
		for (const feeling of screen.getAllByRole('button', { pressed: true })) {
			if (feeling.getAttribute('aria-label') === 'Happy') expect(feeling).toBeDisabled();
		}
		await fireEvent.click(screen.getByRole('button', { name: 'Close perspective' }));
		expect(mocks.mockOnClose).toHaveBeenCalled();
		expect(mocks.mockSaveDraft).not.toHaveBeenCalled();
		expect(mocks.mockUpdateMutateAsync).not.toHaveBeenCalled();
	});
});
