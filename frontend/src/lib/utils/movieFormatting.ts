import { bookSubjects } from './bookFormatting';
import { EMPTY_VALUE } from './emptyValue';

const MONEY_UNITS = [
	{ size: 1e3, suffix: 'K' },
	{ size: 1e6, suffix: 'M' },
	{ size: 1e9, suffix: 'B' },
	{ size: 1e12, suffix: 'T' },
] as const;

/**
 * Compact USD (`$1.2B`, `$316M`, `$950K`, `$999`). One decimal only when
 * non-zero. null or 0 is "unknown" (TMDB reports 0 for no data), never "$0".
 */
export function formatMoneyCompact(usd: number | null): string {
	if (usd == null || usd === 0) return EMPTY_VALUE;
	if (Math.abs(usd) < 1e3) return `$${Math.round(usd)}`;
	let idx = 0;
	for (let i = 0; i < MONEY_UNITS.length; i++) {
		if (Math.abs(usd) >= MONEY_UNITS[i].size) idx = i;
	}
	// Round to one decimal in integer space (avoids 1.15.toFixed(1) === "1.1"),
	// and promote a rounded 1000 (999_999 -> 1000K) to the next unit.
	const scale = (i: number) => Math.round(usd / (MONEY_UNITS[i].size / 10)) / 10;
	let value = scale(idx);
	if (Math.abs(value) >= 1000 && idx < MONEY_UNITS.length - 1) {
		idx += 1;
		value = scale(idx);
	}
	return `$${value}${MONEY_UNITS[idx].suffix}`;
}

/** Full USD with thousands separators (`$1,234,567`); null or 0 -> EMPTY_VALUE. */
export function formatMoneyExact(usd: number | null): string {
	if (usd == null || usd === 0) return EMPTY_VALUE;
	return `$${usd.toLocaleString('en-US', { maximumFractionDigits: 0 })}`;
}

/** Revenue as a percentage of budget; null when either side is unknown (null or 0). */
export function vsBudgetPercent(revenue: number | null, budget: number | null): number | null {
	if (!revenue || !budget) return null;
	return (revenue / budget) * 100;
}

/** `3,455%` (rounded, thousands separators; `<1%` for a positive ratio under 0.5%); null -> EMPTY_VALUE. */
export function formatVsBudget(pct: number | null): string {
	if (pct == null) return EMPTY_VALUE;
	// A tiny positive ratio must not read as a flat loss of everything ("0%").
	if (pct > 0 && pct < 0.5) return '<1%';
	return `${Math.round(pct).toLocaleString('en-US')}%`;
}

// ---------------------------------------------------------------------------
// Movie (TMDB) cells
// ---------------------------------------------------------------------------
//
// Movie rows carry their data in the Content `movie` JSON (list rows) or `response`
// (details query), shaped by backend/internal/adapters/tmdb/parse.go (ShapeMovie).
// Every reader below goes through movieResponse(), which returns null for non-movie
// rows and anything that isn't an object, so a null/foreign payload degrades to EMPTY_VALUE.

export interface MovieCast {
	id: number;
	name: string;
	character?: string;
	order?: number;
}

export interface MovieResponse {
	tmdbId?: number;
	imdbId?: string;
	tagline?: string;
	overview?: string;
	releaseDate?: string;
	year?: number;
	genres?: string[];
	certification?: string;
	runtimeMinutes?: number;
	budget?: number | null;
	revenue?: number | null;
	voteAverage?: number;
	voteCount?: number;
	posterPath?: string | null;
	keywords?: string[];
	cast?: MovieCast[];
	directors?: { id: number; name: string }[];
	collection?: { id?: number; name?: string } | null;
}

/** Minimal row shape the Movie helpers read. */
export interface MovieRow {
	contentType?: string;
	movie?: unknown;
	book?: unknown;
	response?: unknown;
	tags?: string[] | null;
}

/** The parsed Movie payload, or null when the row isn't a Movie or has no usable `movie`/`response`. */
export function movieResponse(row: MovieRow | null | undefined): MovieResponse | null {
	if (!row || row.contentType !== 'MOVIE') return null;
	let r = row.movie ?? row.response;
	if (typeof r === 'string') {
		try {
			r = JSON.parse(r);
		} catch {
			return null;
		}
	}
	if (!r || typeof r !== 'object' || Array.isArray(r)) return null;
	return r as MovieResponse;
}

export interface MoviePerson {
	id: number;
	name: string;
	role: 'director' | 'cast';
	character: string | null;
}

/** Directors first, then cast in billing order. */
export function moviePeople(row: MovieRow | null | undefined): MoviePerson[] {
	const m = movieResponse(row);
	if (!m) return [];
	const directors: MoviePerson[] = (m.directors ?? []).map((d) => ({
		id: d.id,
		name: d.name,
		role: 'director',
		character: null,
	}));
	const cast: MoviePerson[] = [...(m.cast ?? [])]
		.sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
		.map((c) => ({ id: c.id, name: c.name, role: 'cast', character: c.character || null }));
	return [...directors, ...cast];
}

/** Most directors / lead cast names the Cast cell lists; everyone else collapses to `+N`. */
export const CAST_CELL_MAX_DIRECTORS = 2;
export const CAST_CELL_MAX_CAST = 3;

/** Attribute on a clickable cast/director name; its value is the TMDB person id (read by ContentLibrary's cell click). */
export const PERSON_ID_ATTR = 'data-person-id';

/** The names, comma separated, each wrapped in a span carrying its person id so a click can filter by that person. */
function appendPeople(parent: HTMLElement, people: MoviePerson[]): void {
	people.forEach((p, i) => {
		if (i > 0) parent.appendChild(document.createTextNode(', '));
		const name = document.createElement('span');
		name.setAttribute(PERSON_ID_ATTR, String(p.id));
		name.className = 'cursor-pointer hover:underline';
		name.title = `Show movies with ${p.name}`;
		name.textContent = p.name;
		parent.appendChild(name);
	});
}

function castLine(people: MoviePerson[], directors: boolean): HTMLElement {
	const line = document.createElement('div');
	line.dataset.testid = 'cast-line';
	line.className = 'flex w-full min-w-0 items-baseline gap-1';
	const text = document.createElement('span');
	text.className = 'min-w-0 truncate text-foreground';
	if (directors) {
		const marker = document.createElement('span');
		marker.className = 'text-muted-foreground';
		marker.textContent = 'dir.';
		text.appendChild(marker);
		text.appendChild(document.createTextNode(' '));
	}
	appendPeople(text, people);
	line.appendChild(text);
	return line;
}

/**
 * AG Grid cell renderer for the Cast column: plain text on up to two stacked lines.
 * Line 1 the director(s) (prefixed `dir.`), line 2 the lead cast, each one truncating
 * span. A flex-none `+N` (people not named in the cell) ends the last line, so it is never
 * clipped. With no directors the cast is line 1; with no cast `+N` follows the directors.
 * No people -> EMPTY_VALUE.
 */
export function castCellRenderer(params: { data?: MovieRow }): HTMLElement | string {
	if (!params.data) return '';
	const people = moviePeople(params.data);

	const container = document.createElement('div');
	container.className =
		'flex h-full w-full flex-col justify-center overflow-hidden whitespace-nowrap text-[11px] leading-tight';
	if (people.length === 0) {
		container.textContent = EMPTY_VALUE;
		return container;
	}

	const directors = people.filter((p) => p.role === 'director').slice(0, CAST_CELL_MAX_DIRECTORS);
	const cast = people.filter((p) => p.role === 'cast').slice(0, CAST_CELL_MAX_CAST);
	const lines: HTMLElement[] = [];
	if (directors.length > 0) lines.push(castLine(directors, true));
	if (cast.length > 0) lines.push(castLine(cast, false));
	for (const line of lines) container.appendChild(line);

	const extra = people.length - directors.length - cast.length;
	if (extra > 0) {
		const more = document.createElement('span');
		more.dataset.testid = 'cast-more';
		more.className = 'flex-none text-muted-foreground';
		more.textContent = `+${extra}`;
		lines[lines.length - 1].appendChild(more);
	}
	return container;
}

/** Cast tooltip copy text, parallel to `castTooltipItems`: the person's name only. */
export function castTooltipCopyValues(row: MovieRow | null | undefined): string[] {
	return moviePeople(row).map((p) => p.name);
}

/** Cast tooltip checklist rows: name, role (Director / as <character>) and TMDB person id. */
export function castTooltipItems(row: MovieRow | null | undefined): string[] {
	return moviePeople(row).map((p) => {
		const role = p.role === 'director' ? 'Director' : p.character ? `as ${p.character}` : null;
		return [p.name, role, `TMDB #${p.id}`].filter(Boolean).join(' · ');
	});
}

/** TMDB reports 0 for "unknown"; the backend stores null, and this guards a stray 0 too. */
function knownNumber(v: number | null | undefined): number | null {
	return v == null || v === 0 ? null : v;
}

/** Box office = revenue (USD); null when unknown. */
export function boxOfficeValueGetter(params: { data?: MovieRow }): number | null {
	return knownNumber(movieResponse(params.data)?.revenue);
}

export function formatBoxOffice(usd: number | null): string {
	return formatMoneyCompact(usd);
}

export function boxOfficeTooltip(params: { data?: MovieRow }): string {
	const revenue = boxOfficeValueGetter(params);
	return revenue == null ? '' : formatMoneyExact(revenue);
}

/** Budget (USD); null when unknown. Picker-only column. */
export function budgetValueGetter(params: { data?: MovieRow }): number | null {
	return knownNumber(movieResponse(params.data)?.budget);
}

/** Revenue as a percentage of budget; null when either side is unknown. */
export function vsBudgetValueGetter(params: { data?: MovieRow }): number | null {
	const m = movieResponse(params.data);
	return vsBudgetPercent(knownNumber(m?.revenue), knownNumber(m?.budget));
}

export function formatVsBudgetCell(pct: number | null): string {
	return formatVsBudget(pct);
}

/** Multiple, net gain/loss, and the marketing caveat. Empty when revenue or budget is unknown. */
export function vsBudgetTooltip(params: { data?: MovieRow }): string {
	const m = movieResponse(params.data);
	const revenue = knownNumber(m?.revenue);
	const budget = knownNumber(m?.budget);
	const pct = vsBudgetPercent(revenue, budget);
	if (pct == null || revenue == null || budget == null) return '';
	const net = revenue - budget;
	const netText =
		net === 0
			? 'broke even'
			: net > 0
				? `net gain ${formatMoneyExact(net)}`
				: `net loss ${formatMoneyExact(Math.abs(net))}`;
	return (
		`Grossed ${(revenue / budget).toFixed(1)}× its ${formatMoneyExact(budget)} budget (${formatVsBudget(pct)}), ${netText}. ` +
		`Ignores marketing and the studio's share of gross, so under 100% does not mean a loss.`
	);
}

const LOW_VOTE_COUNT = 50;

/** TMDB vote average (0-10); null with no votes. */
export function tmdbScoreValueGetter(params: { data?: MovieRow }): number | null {
	const m = movieResponse(params.data);
	if (!m || !m.voteCount || !m.voteAverage) return null;
	return m.voteAverage;
}

/** One decimal out of 10 (`8.4`), never a percent. */
export function formatTmdbScore(score: number | null): string {
	return score == null ? EMPTY_VALUE : score.toFixed(1);
}

/** True when the score rests on fewer than 50 votes (rendered muted). */
export function hasLowVoteCount(params: { data?: MovieRow }): boolean {
	const m = movieResponse(params.data);
	return m != null && (m.voteCount ?? 0) < LOW_VOTE_COUNT;
}

export function tmdbScoreTooltip(params: { data?: MovieRow }): string {
	const score = tmdbScoreValueGetter(params);
	if (score == null) return '';
	const votes = movieResponse(params.data)?.voteCount ?? 0;
	const base = `${score.toFixed(1)} / 10 from ${votes.toLocaleString('en-US')} votes`;
	return hasLowVoteCount(params) ? `${base} (fewer than ${LOW_VOTE_COUNT} votes, so treat it with caution)` : base;
}

/** US certification (`PG-13`); null when TMDB has none. */
export function ratedValueGetter(params: { data?: MovieRow }): string | null {
	return movieResponse(params.data)?.certification || null;
}

const AGE_RATING_ORDER = ['G', 'PG', 'PG-13', 'R', 'NC-17'];

/** G < PG < PG-13 < R < NC-17; anything else (NR, empty) is null so it sorts last. Mirrors the backend AGE_RATING sort. */
export function ageRatingRank(certification: string | null | undefined): number | null {
	const i = AGE_RATING_ORDER.indexOf((certification ?? '').toUpperCase());
	return i === -1 ? null : i;
}

export function genreValueGetter(params: { data?: MovieRow }): string | null {
	const genres = movieResponse(params.data)?.genres;
	return genres && genres.length > 0 ? genres.join(', ') : null;
}

/** ISO release date (`2010-07-15`); null when unknown. */
export function releasedValueGetter(params: { data?: MovieRow }): string | null {
	return movieResponse(params.data)?.releaseDate || null;
}

/** Local-midnight Date for an ISO release date, the shape AG Grid's date filter compares; null when unknown/invalid. */
export function releasedFilterDate(iso: string | null): Date | null {
	const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso ?? '');
	return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : null;
}

/** `Jul 15, 2010`. Formatted in UTC: a date-only string parses as UTC midnight and would otherwise show the previous day west of UTC. */
export function formatReleased(iso: string | null): string {
	if (!iso) return EMPTY_VALUE;
	const d = new Date(iso);
	if (isNaN(d.getTime())) return EMPTY_VALUE;
	return d.toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC' });
}

export function votesValueGetter(params: { data?: MovieRow }): number | null {
	return knownNumber(movieResponse(params.data)?.voteCount);
}

export function collectionValueGetter(params: { data?: MovieRow }): string | null {
	return movieResponse(params.data)?.collection?.name || null;
}

export function synopsisValueGetter(params: { data?: MovieRow }): string | null {
	return movieResponse(params.data)?.overview || null;
}

export function tmdbIdValueGetter(params: { data?: MovieRow }): number | null {
	return movieResponse(params.data)?.tmdbId ?? null;
}

/**
 * Tags for a row: the real tags (YouTube) when present, else TMDB keywords for a
 * Movie, else Open Library subjects for a Book. Keywords and subjects are source-provided
 * sets; a source vs user tag split is deliberately not modelled here.
 */
export function contentTags(row: MovieRow | null | undefined): string[] | null {
	if (row?.tags && row.tags.length > 0) return row.tags;
	const keywords = movieResponse(row)?.keywords;
	if (keywords && keywords.length > 0) return keywords;
	return bookSubjects(row);
}

/** Display text for a nullable string cell. */
export function textOrEmpty(value: string | null | undefined): string {
	return value ? value : EMPTY_VALUE;
}
