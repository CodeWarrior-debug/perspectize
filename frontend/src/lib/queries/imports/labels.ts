import { gql } from 'graphql-request';

export const SET_IMPORT_ITEM_LABELS = gql`
	mutation SetImportItemLabels($input: SetImportItemLabelsInput!) {
		setImportItemLabels(input: $input) {
			itemsUpdated
			pagesUpdated
			unknownExternalIds
		}
	}
`;

export interface SetImportItemLabelsResult {
	itemsUpdated: number;
	pagesUpdated: number;
	unknownExternalIds: string[];
}

export interface SetImportItemLabelsResponse {
	setImportItemLabels: SetImportItemLabelsResult;
}
