/**
 * The one "no value" glyph for grid cells; keep new formatters on it.
 *
 * Lives in its own module so that `formatting.ts` and the format helpers it imports
 * (e.g. `bookFormatting.ts`) can share it without importing each other.
 */
export const EMPTY_VALUE = '—';
