/**
 * PROTOTYPE fixture (throwaway, delete with the prototype route).
 *
 * The data the three editor structures are compared on: an empty create form and a
 * filled-in edit, with ratings, extra fields, feelings and a written review.
 */

export const CONTENT_NAME =
	"Alysa Liu's FABULOUS gold medal-winning free skate | Winter Olympics 2026 | NBC Sports";

export interface Feeling {
	emoji: string;
	label?: string | null;
	intensity: number;
	note?: string | null;
}

export interface RatingField {
	key: string;
	label: string;
	desc: string;
	value: number | null;
}

/** Storage units, 0–10000, as the real editor holds them. */
const CORE_FIELDS: Omit<RatingField, 'value'>[] = [
	{ key: 'quality', label: 'Quality', desc: 'How well made is this?' },
	{ key: 'agreement', label: 'Agreement', desc: 'Do you agree with it?' },
	{ key: 'importance', label: 'Importance', desc: 'How much does this matter?' },
	{ key: 'confidence', label: 'Confidence', desc: 'How sure are you?' },
];

const EXTRA_FIELDS: Omit<RatingField, 'value'>[] = [
	{ key: 'originality', label: 'Originality', desc: 'How fresh is the take?' },
	{ key: 'clarity', label: 'Clarity', desc: 'Is it easy to follow?' },
	{ key: 'depth', label: 'Depth', desc: 'How deep does it go?' },
	{ key: 'entertainment', label: 'Entertainment', desc: 'How fun was it?' },
];

export const CORE_FIELD_KEYS = CORE_FIELDS.map((f) => f.key);
export const CANDIDATE_FIELDS = [...CORE_FIELDS, ...EXTRA_FIELDS];

export const FILLED_REVIEW = `<p>She landed the triple axel like it was nothing, and the last thirty seconds are the best skating I have seen all season.</p><p>What stays with me is the <strong>quiet</strong> in the arena before the last jump.</p>`;

export const FILLED_FEELINGS: Feeling[] = [
	{ emoji: '🤯', label: 'Mind-blown', intensity: 9200, note: 'The last 30 seconds' },
	{ emoji: '🥹', label: 'Nostalgic', intensity: 6000, note: null },
];

export interface EditorFixture {
	like: 'THUMBS_UP' | 'THUMBS_DOWN' | null;
	fields: RatingField[];
	feelings: Feeling[];
	review: string;
	isPrivate: boolean;
}

export function fixture(mode: 'empty' | 'filled'): EditorFixture {
	if (mode === 'empty') {
		return {
			like: null,
			fields: CORE_FIELDS.map((f) => ({ ...f, value: null })),
			feelings: [],
			review: '',
			isPrivate: false,
		};
	}
	return {
		like: 'THUMBS_UP',
		fields: [
			{ ...CORE_FIELDS[0], value: 9500 },
			{ ...CORE_FIELDS[1], value: 7000 },
			{ ...CORE_FIELDS[2], value: 8000 },
			{ ...CORE_FIELDS[3], value: 8500 },
			{ ...EXTRA_FIELDS[0], value: 9000 },
			{ ...EXTRA_FIELDS[1], value: 8500 },
		],
		feelings: FILLED_FEELINGS.map((f) => ({ ...f })),
		review: FILLED_REVIEW,
		isPrivate: true,
	};
}

/** A stored rating reads as 0–10 in the UI; the field holds 0–10000. */
export const toDisplay = (value: number | null) => (value === null ? null : value);
