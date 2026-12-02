import { descriptorFor } from '#lib/contentTypes/registry.js';
import type { LengthDisplay } from '#lib/queries/content/index.js';
import { EMPTY_VALUE } from './emptyValue';
export * from './movieFormatting';

export { EMPTY_VALUE };

/**
 * Convert length + lengthUnits to display format, to the source's precision
 * (`lengthDisplay.precision`): MINUTES -> h:mm (a TMDB runtime, so no ":00"),
 * anything else (SECONDS, unknown, absent) -> h:mm:ss / m:ss.
 */
export function formatDuration(length: number | null, lengthUnits: string | null, precision?: string | null): string {
	if (length === null) return EMPTY_VALUE;

	if (lengthUnits === 'seconds') {
		return precision === 'MINUTES' ? formatDurationMinutes(length) : formatDurationSeconds(length);
	}

	return `${length} ${lengthUnits}`;
}

/** h:mm from seconds, for lengths a source reports to the minute (142 min -> "2:22", 45 -> "0:45"). */
export function formatDurationMinutes(seconds: number): string {
	const totalMinutes = Math.round(seconds / 60);
	return `${Math.floor(totalMinutes / 60)}:${(totalMinutes % 60).toString().padStart(2, '0')}`;
}

/**
 * Parse a YouTube ISO 8601 duration string (e.g. "PT4M13S", "PT1H2M10S",
 * "PT45S") into total seconds. Returns null if the string doesn't match the
 * expected `PT[nH][nM][nS]` shape (including an empty match, e.g. "PT").
 */
export function parseIsoDuration(iso: string | null | undefined): number | null {
	if (!iso) return null;
	const match = /^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/.exec(iso);
	if (!match) return null;
	const [, hoursStr, minutesStr, secondsStr] = match;
	if (!hoursStr && !minutesStr && !secondsStr) return null;
	const hours = parseInt(hoursStr ?? '0', 10);
	const minutes = parseInt(minutesStr ?? '0', 10);
	const seconds = parseInt(secondsStr ?? '0', 10);
	return hours * 3600 + minutes * 60 + seconds;
}

/**
 * Format a YouTube ISO 8601 duration (from `contentDetails.duration` on a
 * trending/videos.list result) as "M:SS" or "H:MM:SS", for the Discover
 * page's duration badge. Returns null when unparseable so callers can skip
 * rendering the badge entirely — unlike `formatDuration` below, which is for
 * AG Grid cells where an EMPTY_VALUE dash placeholder is expected instead.
 */
export function formatIsoDuration(iso: string | null | undefined): string | null {
	const totalSeconds = parseIsoDuration(iso);
	if (totalSeconds === null) return null;
	const hours = Math.floor(totalSeconds / 3600);
	const minutes = Math.floor((totalSeconds % 3600) / 60);
	const seconds = totalSeconds % 60;
	if (hours > 0) {
		return `${hours}:${minutes.toString().padStart(2, '0')}:${seconds.toString().padStart(2, '0')}`;
	}
	return `${minutes}:${seconds.toString().padStart(2, '0')}`;
}

const DATE_ONLY = /^(\d{4})-(\d{2})-(\d{2})$/;

/**
 * A date-only `YYYY-MM-DD` is a calendar day, so it is built in local time. `new Date('2017-06-12')`
 * would be UTC midnight, which reads as the day before in US timezones. Anything else (a full ISO
 * timestamp) is an instant and parses as before. Returns an Invalid Date for an impossible day.
 */
export function parseDateValue(value: string): Date {
	const m = DATE_ONLY.exec(value);
	if (!m) return new Date(value);
	const [year, month, day] = [Number(m[1]), Number(m[2]), Number(m[3])];
	const date = new Date(year, month - 1, day);
	const real = date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day;
	return real ? date : new Date(NaN);
}

/**
 * Format ISO date string to locale string.
 */
export function formatDate(isoString: string): string {
	const date = parseDateValue(isoString);
	if (isNaN(date.getTime())) return EMPTY_VALUE;
	return date.toLocaleDateString('en-US', {
		year: 'numeric',
		month: 'short',
		day: 'numeric',
	});
}

/**
 * Format ISO date string to locale date + time, for hover tooltips where the
 * exact moment matters (not just the day). No `timeZone` option is passed,
 * so `toLocaleString` uses the browser's local timezone automatically —
 * that's what "translated to browser time" means here, no manual offset math.
 */
export function formatDateTime(isoString: string): string {
	const date = new Date(isoString);
	if (isNaN(date.getTime())) return EMPTY_VALUE;
	return date.toLocaleString('en-US', {
		year: 'numeric',
		month: 'short',
		day: 'numeric',
		hour: 'numeric',
		minute: '2-digit',
	});
}

/**
 * Client-side mirror of the backend's source-data cache window
 * (YOUTUBE_API_CACHE_TTL_SECONDS, default 6h — see backend/.env.example and
 * backend/internal/adapters/youtube/cache.go). This is a UX-only estimate
 * used to skip a pointless "Update source data" round trip and explain why
 * the numbers won't change yet; the backend cache is the actual source of
 * truth and enforces the real TTL independently (a stale or bypassed
 * client-side value here just means an occasional wasted round trip, not a
 * quota risk). Keep this in sync if the backend default ever changes.
 */
export const SOURCE_DATA_COOLDOWN_MS = 6 * 60 * 60 * 1000;

export interface SourceDataCooldown {
	active: boolean;
	remainingMs: number;
}

/**
 * Whether a content item was updated recently enough that refreshing it
 * again would just re-serve the backend's cached source response.
 */
export function getSourceDataCooldown(updatedAtIso: string, now: Date = new Date()): SourceDataCooldown {
	const updatedAt = new Date(updatedAtIso);
	if (isNaN(updatedAt.getTime())) return { active: false, remainingMs: 0 };

	const remainingMs = SOURCE_DATA_COOLDOWN_MS - (now.getTime() - updatedAt.getTime());
	return { active: remainingMs > 0, remainingMs: Math.max(0, remainingMs) };
}

/**
 * Format a millisecond duration as a short "5h 42m" / "42m" string, for
 * cooldown messaging. Rounds up so it never reads "0m" while time remains.
 */
export function formatRemainingTime(ms: number): string {
	if (ms <= 0) return '0m';
	const totalMinutes = Math.ceil(ms / 60_000);
	const hours = Math.floor(totalMinutes / 60);
	const minutes = totalMinutes % 60;
	if (hours > 0 && minutes > 0) return `${hours}h ${minutes}m`;
	if (hours > 0) return `${hours}h`;
	return `${minutes}m`;
}

/**
 * Duration cell tooltip: the value plus the format it is in, so the unit is
 * clear ("2:59 (h:mm)" for a movie runtime, "3:47 (m:ss)", "1:02:03 (h:mm:ss)").
 */
export function durationTooltip(params: {
	data?: { length: number | null; lengthUnits: string | null; lengthDisplay?: LengthDisplay | null };
}): string {
	const d = params.data;
	if (!d || d.length == null) return '';
	const precision = d.lengthDisplay?.precision;
	const text = formatDuration(d.length, d.lengthUnits, precision);
	if (d.lengthUnits !== 'seconds') return text;
	const unit = precision === 'MINUTES' ? 'h:mm' : d.length >= 3600 ? 'h:mm:ss' : 'm:ss';
	return `${text} (${unit})`;
}

/**
 * AG Grid value getter for duration column.
 */
export function durationValueGetter(params: {
	data?: { length: number | null; lengthUnits: string | null; lengthDisplay?: LengthDisplay | null };
}): string {
	if (!params.data) return EMPTY_VALUE;
	return formatDuration(params.data.length, params.data.lengthUnits, params.data.lengthDisplay?.precision);
}

/**
 * AG Grid filter value getter for duration column.
 * Returns raw seconds so agNumberColumnFilter compares numerically.
 */
export function durationFilterValueGetter(params: { data?: { length: number | null } }): number | null {
	return params.data?.length ?? null;
}

/**
 * Format seconds as `m:ss` below an hour and `h:mm:ss` from 3600 up. The one
 * duration formatter, shared by YouTube (`formatDuration`), Movie runtime and
 * filter chips.
 */
export function formatDurationSeconds(seconds: number): string {
	const pad = (n: number) => n.toString().padStart(2, '0');
	const h = Math.floor(seconds / 3600);
	const m = Math.floor((seconds % 3600) / 60);
	const s = seconds % 60;
	if (h > 0) return `${h}:${pad(m)}:${pad(s)}`;
	return `${m}:${pad(s)}`;
}

/**
 * Parse duration filter input. Accepts "h:mm:ss", "m:ss" or plain seconds.
 * Returns total seconds, or null if unparseable.
 */
export function parseDurationInput(text: string | null): number | null {
	if (text == null || text.trim() === '') return null;
	const trimmed = text.trim();
	if (trimmed.includes(':')) {
		const parts = trimmed.split(':');
		if (parts.length > 3) return null;
		const nums = parts.map((p) => parseInt(p, 10));
		if (nums.some((n) => isNaN(n))) return null;
		return nums.reduce((total, n) => total * 60 + n, 0);
	}
	const n = parseFloat(trimmed);
	return isNaN(n) ? null : n;
}

/**
 * AG Grid value formatter for date columns.
 */
export function dateValueFormatter(params: { value?: string }): string {
	return params.value ? formatDate(params.value) : EMPTY_VALUE;
}

/**
 * AG Grid row ID getter for content rows.
 */
export function contentRowId(params: { data?: { id: string | number } }): string {
	return String(params.data?.id ?? '');
}

/**
 * Format count numbers with K/M/B suffixes (space before suffix).
 */
export function formatCount(count: number | null): string {
	if (count === null) return EMPTY_VALUE;
	if (count < 1000) return String(count);
	if (count < 1_000_000) return `${(count / 1_000).toFixed(1)} K`;
	if (count < 1_000_000_000) return `${(count / 1_000_000).toFixed(1)} M`;
	return `${(count / 1_000_000_000).toFixed(1)} B`;
}

/**
 * Format count with comma separators for exact display.
 */
export function formatCountExact(count: number | null): string {
	// Empty (not EMPTY_VALUE): the tooltip layer treats '' as "nothing to show" and opens no popover.
	if (count === null) return '';
	return count.toLocaleString('en-US');
}

/**
 * Format date in compact form: "MMM 'YY" (e.g., "Jul '10") for tight columns.
 */
export function formatDateCompact(isoString: string | null): string {
	if (!isoString) return EMPTY_VALUE;
	const date = new Date(isoString);
	if (isNaN(date.getTime())) return EMPTY_VALUE;
	const month = date.toLocaleDateString('en-US', { month: 'short', timeZone: 'UTC' });
	const year = String(date.getUTCFullYear()).slice(2);
	return `${month} '${year}`;
}

/**
 * Format YouTube publish date (ISO string).
 */
export function formatPublishDate(isoString: string | null): string {
	if (!isoString) return EMPTY_VALUE;
	return formatDate(isoString);
}

/**
 * Format a claim's `YYYY-MM-DD` date (Content.customFields) as "Oct 23, 2026". A bare date has no
 * time, so it is built as a local calendar day: `new Date('2026-10-23')` would read it as UTC
 * midnight and show the 22nd west of UTC. Anything that is not a real calendar date is the
 * grid placeholder.
 */
export function formatClaimDate(value: unknown): string {
	if (typeof value !== 'string') return EMPTY_VALUE;
	const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());
	if (!m) return EMPTY_VALUE;
	const year = Number(m[1]);
	const month = Number(m[2]);
	const day = Number(m[3]);
	const date = new Date(year, month - 1, day);
	// Rejects overflow such as 2026-02-31, which the Date constructor would roll into March.
	if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) return EMPTY_VALUE;
	return date.toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' });
}

/**
 * A viewer's perspective rating, stored on the 0-10000 scale, shown as a 0-100
 * score. Empty when the viewer hasn't rated that field.
 */
export function formatRatingScore(value: unknown): string {
	if (typeof value !== 'number') return EMPTY_VALUE;
	return String(Math.round(value / 100));
}

/**
 * Format tags array to comma-separated string.
 */
export function formatTags(tags: string[] | null): string {
	if (!tags || tags.length === 0) return EMPTY_VALUE;
	return tags.join(', ');
}

/**
 * Truncate description with ellipsis.
 */
export function truncateDescription(desc: string | null, maxLength = 100): string {
	if (!desc) return EMPTY_VALUE;
	if (desc.length <= maxLength) return desc;
	return desc.substring(0, maxLength) + '...';
}

/**
 * Extract video ID from YouTube URL.
 */
export function extractVideoIdFromUrl(url: string | null): string | null {
	if (!url) return null;
	try {
		const urlObj = new URL(url);
		// youtube.com/watch?v=ID
		if (urlObj.hostname.includes('youtube.com') && urlObj.pathname === '/watch') {
			return urlObj.searchParams.get('v');
		}
		// youtu.be/ID
		if (urlObj.hostname === 'youtu.be') {
			return urlObj.pathname.slice(1);
		}
		return null;
	} catch {
		return null;
	}
}

/**
 * AG Grid cell renderer for item column with thumbnail and clickable title.
 */
export function itemCellRenderer(params: { data?: { name: string; url: string | null } }): HTMLElement | string {
	if (!params.data) return '';

	const container = document.createElement('div');
	container.className = 'flex items-center gap-2';

	// Thumbnail
	const videoId = extractVideoIdFromUrl(params.data.url);
	if (videoId) {
		const img = document.createElement('img');
		img.src = `https://i.ytimg.com/vi/${videoId}/default.jpg`;
		img.alt = '';
		img.className = 'w-10 h-8 object-cover rounded thumbnail-mobile-hide';
		container.appendChild(img);
	}

	// Title link
	if (params.data.url) {
		const a = document.createElement('a');
		a.href = params.data.url;
		a.target = '_blank';
		a.rel = 'noopener noreferrer';
		a.className = 'text-primary hover:underline';
		a.textContent = params.data.name;
		container.appendChild(a);
	} else {
		const span = document.createElement('span');
		span.textContent = params.data.name;
		container.appendChild(span);
	}

	return container;
}

/**
 * AG Grid cell renderer for the Type column: the type's glyph, labelled for screen readers. Glyph and
 * label come from the content-type registry; a type with no descriptor gets the neutral glyph.
 */
export function typeCellRenderer(params: { data?: { contentType: string } }): HTMLElement | string {
	if (!params.data) return '';

	const type = descriptorFor(params.data.contentType);
	const container = document.createElement('div');
	container.className = 'flex items-center justify-center h-full w-full';

	if (type.icon.kind === 'markup') {
		container.classList.add('text-primary');
		container.innerHTML = type.icon.svg;
		container.appendChild(srOnlyText(type.label));
		return container;
	}

	const svg = document.createElementNS(SVG_NS, 'svg');
	svg.setAttribute('width', '20');
	svg.setAttribute('height', '20');
	svg.setAttribute('viewBox', '0 0 24 24');
	if (type.icon.kind === 'brand') {
		svg.setAttribute('fill', type.icon.fill);
	} else {
		// Outlined in the theme's muted colour, not a brand colour.
		svg.setAttribute('fill', 'none');
		svg.setAttribute('stroke', 'var(--color-muted-foreground)');
		svg.setAttribute('stroke-width', '2');
		svg.setAttribute('stroke-linecap', 'round');
		svg.setAttribute('stroke-linejoin', 'round');
	}
	const path = document.createElementNS(SVG_NS, 'path');
	path.setAttribute('d', type.icon.d);
	svg.appendChild(path);

	// A video and a claim carry the raw type as hidden text (the grid's text matching reads it) and no title:
	// their glyph already says what they are. Other types get a title with the label.
	if (type.isVideo || type.type === 'CLAIM') {
		container.appendChild(srOnlyText(params.data.contentType ?? ''));
		container.appendChild(svg);
	} else {
		container.title = type.label;
		container.appendChild(svg);
		container.appendChild(srOnlyText(type.label));
	}

	return container;
}

const SVG_NS = 'http://www.w3.org/2000/svg';

function srOnlyText(text: string): HTMLSpanElement {
	const span = document.createElement('span');
	span.className = 'sr-only';
	span.textContent = text;
	return span;
}

/**
 * Perspectize glasses SVG path data (inline SVG for AG Grid cell renderer).
 * Simple glasses silhouette using currentColor.
 */
const GLASSES_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
  <!-- Left lens -->
  <circle cx="7.5" cy="13.5" r="3.5"/>
  <!-- Right lens -->
  <circle cx="16.5" cy="13.5" r="3.5"/>
  <!-- Bridge -->
  <line x1="11" y1="13.5" x2="13" y2="13.5"/>
  <!-- Left arm -->
  <line x1="4" y1="13.5" x2="2" y2="11"/>
  <!-- Right arm -->
  <line x1="20" y1="13.5" x2="22" y2="11"/>
</svg>`;

/**
 * Perspectize column header component class for AG Grid.
 * AG Grid headerComponent requires a class with init() and getGui() methods.
 */
export class PerspectiveHeaderRenderer {
	private eGui!: HTMLElement;

	init(): void {
		this.eGui = document.createElement('div');
		this.eGui.className = 'flex items-center justify-center w-full h-full';
		this.eGui.innerHTML = GLASSES_SVG;
		// No native `title` — the column's `headerTooltip` already shows this text,
		// and a title on top of it renders two stacked tooltips.
	}

	getGui(): HTMLElement {
		return this.eGui;
	}
}

/**
 * AG Grid cell renderer for the Perspectize column.
 * Shows "+" if user has no perspective on this row, or glasses icon if they do.
 * Reads perspectivesByContentId from AG Grid context.
 */
export function perspectiveCellRenderer(params: {
	data?: { id: string };
	context?: { perspectivesByContentId?: Map<string, unknown> };
}): HTMLElement {
	const container = document.createElement('div');
	container.className = 'h-full w-full flex items-center justify-center cursor-pointer';

	const hasPerspective = params.context?.perspectivesByContentId?.has(params.data?.id ?? '');

	if (hasPerspective) {
		container.innerHTML = GLASSES_SVG;
		container.title = 'Edit your perspective';
		// row-accent is the primary, or the foreground when the primary is too close to the page to show
		// (Midnight), so the glasses stay visible on every preset.
		container.style.color = 'var(--color-row-accent)';
	} else {
		const span = document.createElement('span');
		span.textContent = '+';
		span.className = 'text-xl font-bold leading-none';
		span.style.color = 'color-mix(in srgb, var(--color-muted-foreground) 40%, transparent)';
		container.appendChild(span);
		container.title = 'Add a perspective';
	}

	return container;
}

/**
 * AG Grid cell renderer for category column.
 * Shows category label if assigned, or '+' icon for empty cells.
 */
export function categoryCellRenderer(params: {
	data?: {
		primaryCategory: {
			label: string;
			description: string | null;
			wikidataQid: string;
			wikipediaUrl?: string | null;
		} | null;
	};
}): HTMLElement {
	const container = document.createElement('div');
	// h-full w-full required for flexbox centering to fill entire cell (Decision 6 gotcha)
	container.style.cssText = 'display:flex;align-items:center;height:100%;width:100%;cursor:pointer;';

	const category = params.data?.primaryCategory;
	if (category) {
		// Label links out to Wikipedia when available; clicking elsewhere in the
		// cell still opens the category-edit popover (see ContentLibrary's grid
		// cell click handler).
		const label: HTMLElement = category.wikipediaUrl ? document.createElement('a') : document.createElement('span');
		label.textContent = category.label;
		// No native `title` — the column's context.tooltipSpec hover popover already
		// covers this cell, and a title on top of it renders two stacked tooltips.
		label.style.cssText = 'overflow:hidden;text-overflow:ellipsis;white-space:nowrap;';
		if (category.wikipediaUrl && label instanceof HTMLAnchorElement) {
			label.href = category.wikipediaUrl;
			label.target = '_blank';
			label.rel = 'noopener noreferrer';
			label.style.textDecoration = 'underline';
			label.addEventListener('click', (e) => e.stopPropagation());
		}
		container.appendChild(label);
	} else {
		const plus = document.createElement('span');
		plus.textContent = '+';
		plus.style.cssText = 'color:color-mix(in srgb, var(--color-muted-foreground) 40%, transparent);font-size:18px;';
		container.appendChild(plus);
	}

	return container;
}

/**
 * AG Grid cell renderer for content name column.
 * Returns an anchor if URL exists, otherwise a span.
 */
export function nameCellRenderer(params: { data?: { name: string; url: string | null } }): HTMLElement | string {
	if (!params.data) return '';
	if (params.data.url) {
		const a = document.createElement('a');
		a.href = params.data.url;
		a.target = '_blank';
		a.rel = 'noopener noreferrer';
		a.className = 'text-primary hover:underline';
		a.textContent = params.data.name;
		return a;
	}
	const span = document.createElement('span');
	span.textContent = params.data.name;
	return span;
}
