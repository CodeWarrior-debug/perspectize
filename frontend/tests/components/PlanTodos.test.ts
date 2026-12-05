import { expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import { QueryClient } from '@tanstack/svelte-query';
import type { GridApi } from '@ag-grid-community/core';
import { queryKeys } from '#lib/queries/keys.js';
import { readPlanTodos } from '#lib/queries/userTodos/planTodoReader.js';
import type { ListPlanTodo } from '#lib/queries/userTodos/myTodosByContent.js';
import PlanTodosHarness from '../helpers/PlanTodosHarness.svelte';

const graphqlRequest = vi.hoisted(() => vi.fn());
vi.mock('#lib/queries/client.js', () => ({ graphqlRequest }));

function todo(label: string): ListPlanTodo {
	return {
		id: label,
		action: { label },
		priority: null,
		status: 'NOT_STARTED',
		percentComplete: 0,
		dueDate: null,
		list: null,
		listPosition: null,
	};
}

function setup() {
	graphqlRequest.mockReset();
	graphqlRequest.mockImplementation(() => new Promise(() => {}));
	const queryClient = new QueryClient();
	let displayed = [2];
	const redraws: (string | undefined)[] = [];
	const api = {
		isDestroyed: () => false,
		forEachNodeAfterFilterAndSort: (visit: (node: { data: { id: number } }) => void) => {
			for (const id of displayed) visit({ data: { id } });
		},
		getRowNode: (id: string) => ({ id }),
		refreshCells: () => redraws.push(readPlanTodos(2)?.[0]?.action.label),
	} as unknown as GridApi;
	const props = (viewerId: number | null, shown = true) => ({
		queryClient,
		api,
		viewerId,
		shown,
	});
	const seed = (viewer: number, row: number, todos: ListPlanTodo[]) =>
		queryClient.setQueryData(queryKeys.myTodosByContent.entry(viewer, row), todos);
	return {
		props,
		redraws,
		seed,
		showRows: (ids: number[]) => {
			displayed = ids;
		},
	};
}

it('waits for the displayed rows only, reacts to a same-count filter change, and allows hidden plan columns', async () => {
	const { props, seed, showRows } = setup();
	const view = render(PlanTodosHarness, { props: props(7) });
	expect(screen.getByText('Waiting')).toBeTruthy();
	seed(7, 2, []);
	await screen.findByText('Ready');

	showRows([4]);
	await fireEvent.click(screen.getByRole('button', { name: 'Update model' }));
	expect(screen.getByText('Waiting')).toBeTruthy();

	await view.rerender(props(7, false));
	expect(screen.getByText('Ready')).toBeTruthy();
});

it('retries a failed initial load for missing displayed rows without changing the model', async () => {
	const { props, seed, showRows } = setup();
	showRows([2, 4]);
	seed(7, 2, []);
	const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
	try {
		const failure = new Error('offline');
		graphqlRequest.mockRejectedValueOnce(failure);
		render(PlanTodosHarness, { props: props(7) });
		await waitFor(() => expect(logged).toHaveBeenCalledWith('Loading plan todos failed', failure));
		expect(screen.getByText('Waiting')).toBeTruthy();
		expect(graphqlRequest).toHaveBeenCalledTimes(1);

		let finishRetry!: (value: { myTodosByContent: [] }) => void;
		graphqlRequest.mockImplementationOnce(
			() =>
				new Promise((resolve) => {
					finishRetry = resolve;
				}),
		);
		const retry = screen.getByRole('button', { name: 'Retry loading plan data' });
		await fireEvent.click(retry);
		await fireEvent.click(retry);
		expect(graphqlRequest).toHaveBeenCalledTimes(2);
		expect(graphqlRequest).toHaveBeenLastCalledWith(expect.any(String), { contentIds: [4] });
		expect(screen.getByText('Waiting')).toBeTruthy();

		finishRetry({ myTodosByContent: [] });
		await screen.findByText('Ready');
	} finally {
		logged.mockRestore();
	}
});

it('redraws after clearing the old reader and when the next viewer reuses fresh entries', async () => {
	const { props, redraws, seed } = setup();
	for (const [viewer, label] of [
		[7, 'Old'],
		[8, 'New'],
	] as const) {
		seed(viewer, 2, [todo(label)]);
		seed(viewer, 4, []);
	}
	const view = render(PlanTodosHarness, { props: props(7) });
	await waitFor(() => expect(redraws.at(-1)).toBe('Old'));
	redraws.length = 0;

	await view.rerender(props(8));
	expect(redraws).toEqual([undefined, 'New']);
	expect(graphqlRequest).not.toHaveBeenCalled();

	await view.rerender(props(null));
	expect(redraws.at(-1)).toBeUndefined();
	expect(readPlanTodos(2)).toBeUndefined();
});
