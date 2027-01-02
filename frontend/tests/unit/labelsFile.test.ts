import { describe, it, expect } from 'vitest';
import { parseLabelsFile } from '#lib/utils/labelsFile.js';
import { ImportFileError } from '#lib/utils/importFile.js';

describe('parseLabelsFile', () => {
	it('keeps externalId and labels only', () => {
		const text = JSON.stringify([
			{ externalId: '12', labels: ['Family'], title: 'ignored' },
			{ externalId: '13', labels: [] },
		]);
		expect(parseLabelsFile(text)).toEqual([
			{ externalId: '12', labels: ['Family'] },
			{ externalId: '13', labels: [] },
		]);
	});

	it.each([
		['{nope', "That file isn't valid JSON."],
		['{"externalId":"1"}', 'The file must be a list of {externalId, labels}.'],
		['[]', 'The file must be a list of {externalId, labels}.'],
		['[{"labels":[]}]', 'Entry 1 is missing externalId.'],
		['[{"externalId":"1","labels":[]},{"externalId":"2"}]', 'Entry 2 needs a labels list of text.'],
		['[{"externalId":"1","labels":[3]}]', 'Entry 1 needs a labels list of text.'],
	])('refuses %s', (text, message) => {
		expect(() => parseLabelsFile(text)).toThrow(new ImportFileError(message));
	});
});
