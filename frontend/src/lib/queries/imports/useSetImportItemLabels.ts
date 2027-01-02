import { createMutation, useQueryClient, type QueryClient } from '@tanstack/svelte-query';
import { graphqlRequest } from '../client';
import { queryKeys } from '../keys';
import { SET_IMPORT_ITEM_LABELS, type SetImportItemLabelsResponse } from './labels';
import type { ItemLabelsInput } from '#lib/utils/labelsFile.js';

export interface SetLabelsVars {
	jobId: string;
	sourceId: string;
	items: ItemLabelsInput[];
}

/** The sheet shows the new labels; library lists and details do too when pages changed. */
export function setImportItemLabelsOnSuccess(client: QueryClient, jobId: string, pagesUpdated: number) {
	const keys: (readonly unknown[])[] = [queryKeys.imports.detail(jobId)];
	if (pagesUpdated > 0) keys.push(queryKeys.content.lists(), queryKeys.content.details(), queryKeys.metrics.lists());
	return Promise.all(keys.map((queryKey) => client.invalidateQueries({ queryKey })));
}

/** Admin: sets labels on one source's staged rows and the pages imported from them. */
export function useSetImportItemLabels() {
	const client = useQueryClient();
	return createMutation(() => ({
		mutationFn: (vars: SetLabelsVars) =>
			graphqlRequest<SetImportItemLabelsResponse>(SET_IMPORT_ITEM_LABELS, {
				input: { sourceId: Number(vars.sourceId), items: vars.items },
			}),
		onSuccess: (data: SetImportItemLabelsResponse, vars: SetLabelsVars) =>
			setImportItemLabelsOnSuccess(client, vars.jobId, data.setImportItemLabels.pagesUpdated),
	}));
}
