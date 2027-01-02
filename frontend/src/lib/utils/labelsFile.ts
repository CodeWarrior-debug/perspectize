/**
 * Reads a labels file, a JSON list of `{externalId, labels}`, for `setImportItemLabels`. Only the
 * shape is checked here; the server enforces the limits and its refusal is shown as-is.
 */
import { ImportFileError } from './importFile.js';

export interface ItemLabelsInput {
	externalId: string;
	labels: string[];
}

/** Throws ImportFileError with a sentence the admin can act on. */
export function parseLabelsFile(text: string): ItemLabelsInput[] {
	let parsed: unknown;
	try {
		parsed = JSON.parse(text);
	} catch {
		throw new ImportFileError("That file isn't valid JSON.");
	}
	if (!Array.isArray(parsed) || parsed.length === 0) {
		throw new ImportFileError('The file must be a list of {externalId, labels}.');
	}
	return parsed.map((raw: unknown, i: number): ItemLabelsInput => {
		const row = (raw ?? {}) as Record<string, unknown>;
		if (typeof row.externalId !== 'string') throw new ImportFileError(`Entry ${i + 1} is missing externalId.`);
		if (!Array.isArray(row.labels) || !row.labels.every((l) => typeof l === 'string')) {
			throw new ImportFileError(`Entry ${i + 1} needs a labels list of text.`);
		}
		return { externalId: row.externalId, labels: row.labels as string[] };
	});
}
