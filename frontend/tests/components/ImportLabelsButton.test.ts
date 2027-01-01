import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent } from '@testing-library/svelte';
import ImportLabelsButton from '#lib/components/imports/ImportLabelsButton.svelte';
import { setImportItemLabelsOnSuccess } from '#lib/queries/imports/useSetImportItemLabels.js';
import { queryKeys } from '#lib/queries/keys.js';
import { invalidationOutcome, makeClient, seed } from '../helpers/queryBudget';

const state = vi.hoisted(() => ({ pending: false, mutate: vi.fn() }));
vi.mock('#lib/queries/imports/useSetImportItemLabels.js', async (importOriginal) => ({
	...(await importOriginal<typeof import('#lib/queries/imports/useSetImportItemLabels.js')>()),
	useSetImportItemLabels: () => ({
		get isPending() {
			return state.pending;
		},
		mutate: state.mutate,
	}),
}));

const BUTTON = /set labels from file/i;
const source = (sourceType: string) => ({ id: '7', sourceType }) as never;
const props = { jobId: '3', sources: [source('CANDIDATE_FILE')], isAdmin: true };

function chooseFile(text: string) {
	fireEvent.change(screen.getByLabelText('Choose a labels file'), {
		target: { files: [new File([text], 'labels.json', { type: 'application/json' })] },
	});
}

beforeEach(() => {
	vi.clearAllMocks();
	state.pending = false;
});
afterEach(cleanup);

describe('ImportLabelsButton', () => {
	it('is hidden for a non-admin', () => {
		render(ImportLabelsButton, { props: { ...props, isAdmin: false } });
		expect(screen.queryByRole('button', { name: BUTTON })).toBeNull();
	});

	it('is hidden for an import with no file source', () => {
		render(ImportLabelsButton, { props: { ...props, sources: [source('YOUTUBE_CHANNEL')] } });
		expect(screen.queryByRole('button', { name: BUTTON })).toBeNull();
	});

	it('is disabled while saving', () => {
		state.pending = true;
		render(ImportLabelsButton, { props });
		expect(screen.getByRole('button', { name: /setting labels/i }).hasAttribute('disabled')).toBe(true);
	});

	it('a bad file shows why and sends nothing', async () => {
		render(ImportLabelsButton, { props });
		chooseFile('{nope');
		expect(await screen.findByRole('alert')).toHaveTextContent("That file isn't valid JSON.");
		expect(state.mutate).not.toHaveBeenCalled();
	});

	it('sends the entries for the file source and reports the three counts', async () => {
		state.mutate.mockImplementation((_vars: unknown, opts: { onSuccess: (d: unknown) => void }) =>
			opts.onSuccess({ setImportItemLabels: { itemsUpdated: 2, pagesUpdated: 1, unknownExternalIds: ['x', 'y'] } }),
		);
		render(ImportLabelsButton, { props });
		chooseFile('[{"externalId":"12","labels":["Family"]}]');

		const status = await screen.findByRole('status');
		expect(status.textContent?.replace(/\s+/g, ' ')).toContain(
			'Labels set on 2 rows and 1 imported page. 2 entries matched no row.',
		);
		expect(state.mutate.mock.calls[0][0]).toEqual({
			jobId: '3',
			sourceId: '7',
			items: [{ externalId: '12', labels: ['Family'] }],
		});
	});

	it("shows the server's refusal", async () => {
		state.mutate.mockImplementation((_vars: unknown, opts: { onError: (e: unknown) => void }) =>
			opts.onError({ response: { errors: [{ message: 'invalid input: entry 1: externalId "1" appears twice' }] } }),
		);
		render(ImportLabelsButton, { props });
		chooseFile('[{"externalId":"1","labels":[]}]');
		expect(await screen.findByRole('alert')).toHaveTextContent(/appears twice/);
	});
});

describe('setImportItemLabelsOnSuccess', () => {
	const sheet = queryKeys.imports.detail('3');
	const list = [...queryKeys.content.lists(), { sort: 'name' }];
	// Every content detail goes stale: the result carries counts, not the ids of the pages changed.
	const detail = queryKeys.content.row('12');
	// The contentMetrics grid shows the same rows, so it goes stale with them.
	const metrics = queryKeys.metrics.list({ columns: [] });
	const unrelated = [queryKeys.imports.detail('4'), queryKeys.imports.lists()];

	const outcome = async (pagesUpdated: number) => {
		const client = makeClient();
		const keys = [sheet, list, detail, metrics, ...unrelated];
		keys.forEach((key) => seed(client, key));
		await setImportItemLabelsOnSuccess(client, '3', pagesUpdated);
		return invalidationOutcome(client, keys);
	};

	it('refetches only the sheet when no page changed', async () => {
		expect(await outcome(0)).toEqual({ invalidated: [sheet], untouched: [list, detail, metrics, ...unrelated] });
	});

	it('also evicts library lists, the metrics grid and details when pages changed', async () => {
		expect(await outcome(2)).toEqual({ invalidated: [sheet, list, detail, metrics], untouched: unrelated });
	});
});
