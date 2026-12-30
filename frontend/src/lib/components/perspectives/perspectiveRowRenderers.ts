import { descriptorFor } from '#lib/contentTypes/registry.js';
import type { PerspectivesPageContentRef, PerspectivesPageRow } from '#lib/queries/metrics/index.js';
import { authorCellText } from '#lib/utils/bookFormatting.js';
import { EMPTY_VALUE } from '#lib/utils/emptyValue.js';
import { movieResponse } from '#lib/utils/movieFormatting.js';
import { formatRating, type PerspectiveMetric } from '#lib/utils/perspectivesMetrics/registry.js';
import { webPageSite } from '#lib/utils/webPage.js';

const SVG_NS = 'http://www.w3.org/2000/svg';

/**
 * Strips HTML tags and collapses whitespace into a single-line plain-text excerpt.
 * Safe pure string helper for table cells and mobile cards (output is always set via textContent).
 */
export function stripHtmlToText(html: string | null | undefined): string {
	if (!html) return '';
	let text = html.replace(/<\s*br\s*\/?>/gi, ' ').replace(/<\/(?:p|div|li|h[1-6]|blockquote|tr|td|th)>/gi, ' ');
	let prev: string;
	do {
		prev = text;
		text = text.replace(/<[^>]*>/g, '');
	} while (text !== prev);
	// One pass, so an escaped entity such as "&amp;lt;" is decoded only once.
	return text
		.replace(/&(#x[0-9a-f]+|#[0-9]+|nbsp|lt|gt|quot|amp);/gi, decodeEntity)
		.replace(/\s+/g, ' ')
		.trim();
}

const NAMED_ENTITIES: Record<string, string> = { nbsp: ' ', lt: '<', gt: '>', quot: '"', amp: '&' };

function decodeEntity(entity: string, body: string): string {
	if (body[0] !== '#') return NAMED_ENTITIES[body.toLowerCase()] ?? entity;
	const hex = body[1] === 'x' || body[1] === 'X';
	const code = Number.parseInt(body.slice(hex ? 2 : 1), hex ? 16 : 10);
	return code <= 0x10ffff ? String.fromCodePoint(code) : entity;
}

/** Extracts display title, type label, and creator/type subline for a perspective's content ref. */
export function perspectiveContentMeta(content: PerspectivesPageContentRef | null | undefined): {
	title: string;
	typeLabel: string;
	subline: string;
} {
	if (!content) {
		return { title: 'Standalone perspective', typeLabel: 'Note', subline: '' };
	}
	const descriptor = descriptorFor(content.contentType);
	const title = content.displayTitle || content.name;
	let subline = '';
	if (content.contentType === 'BIBLE_PASSAGE' && content.displayTitle) {
		subline = content.name;
	} else if (content.contentType === 'YOUTUBE_VIDEO' && content.channelTitle) {
		subline = content.channelTitle;
	} else if (content.contentType === 'BOOK') {
		subline = authorCellText(content);
	} else if (content.contentType === 'MOVIE') {
		const year = movieResponse(content)?.year;
		subline = year ? String(year) : '';
	} else if (content.contentType === 'WEB_PAGE') {
		subline = webPageSite(content) ?? '';
	}
	return {
		title,
		typeLabel: descriptor.label,
		subline: subline || descriptor.label,
	};
}

/** Reads a standard or optional metric storage value (0-10000) from a perspective row. */
export function getRowMetricValue(
	row: PerspectivesPageRow,
	metric: PerspectiveMetric,
	extraIndex?: number,
): number | null {
	switch (metric) {
		case 'QUALITY':
			return row.quality;
		case 'AGREEMENT':
			return row.agreement;
		case 'IMPORTANCE':
			return row.importance;
		case 'CONFIDENCE':
			return row.confidence;
		default:
			return extraIndex !== undefined && extraIndex >= 0 ? (row.metricValues?.[extraIndex] ?? null) : null;
	}
}

function createLockIconSvg(): SVGSVGElement {
	const svg = document.createElementNS(SVG_NS, 'svg');
	svg.setAttribute('width', '12');
	svg.setAttribute('height', '12');
	svg.setAttribute('viewBox', '0 0 24 24');
	svg.setAttribute('fill', 'none');
	svg.setAttribute('stroke', 'currentColor');
	svg.setAttribute('stroke-width', '2');
	svg.setAttribute('stroke-linecap', 'round');
	svg.setAttribute('stroke-linejoin', 'round');
	svg.setAttribute('aria-hidden', 'true');
	const rect = document.createElementNS(SVG_NS, 'rect');
	rect.setAttribute('width', '18');
	rect.setAttribute('height', '11');
	rect.setAttribute('x', '3');
	rect.setAttribute('y', '11');
	rect.setAttribute('rx', '2');
	rect.setAttribute('ry', '2');
	const path = document.createElementNS(SVG_NS, 'path');
	path.setAttribute('d', 'M7 11V7a5 5 0 0 1 10 0v4');
	svg.appendChild(rect);
	svg.appendChild(path);
	return svg;
}

/** AG Grid cell renderer for the Content column: type badge, clickable title, and creator/type subline. */
export function createPerspectiveContentRenderer(onOpenDetails: (contentId: string) => void) {
	return (params: { data?: PerspectivesPageRow }): HTMLElement | string => {
		const row = params.data;
		if (!row) return '';
		const meta = perspectiveContentMeta(row.content);

		const wrap = document.createElement('div');
		wrap.className = 'flex flex-col justify-center h-full w-full min-w-0 py-1 leading-snug whitespace-normal';

		const top = document.createElement('div');
		top.className = 'flex items-center gap-1.5 min-w-0';

		const badge = document.createElement('span');
		badge.className =
			'shrink-0 inline-flex items-center leading-none rounded border border-border bg-muted px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground';
		badge.textContent = meta.typeLabel;
		top.appendChild(badge);

		if (row.content?.id) {
			const btn = document.createElement('button');
			btn.type = 'button';
			btn.className =
				'min-w-0 truncate text-left font-serif font-slot-cell text-[13px] leading-snug font-medium text-foreground hover:underline decoration-primary/40 cursor-pointer';
			btn.textContent = meta.title;
			btn.title = meta.title;
			btn.addEventListener('click', (e) => {
				e.stopPropagation();
				onOpenDetails(row.content!.id);
			});
			top.appendChild(btn);
		} else {
			const span = document.createElement('span');
			span.className = 'min-w-0 truncate text-[13px] leading-snug font-medium text-muted-foreground';
			span.textContent = meta.title;
			top.appendChild(span);
		}

		wrap.appendChild(top);

		if (meta.subline) {
			const sub = document.createElement('div');
			sub.className = 'mt-0.5 truncate text-[11px] leading-tight text-muted-foreground';
			sub.textContent = meta.subline;
			wrap.appendChild(sub);
		}

		return wrap;
	};
}

/** AG Grid cell renderer for the Owner column: "you" pill or username, plus a lock + "Private" badge. */
export function createOwnerCellRenderer(getCurrentUserId: () => number | null) {
	return (params: { data?: PerspectivesPageRow }): HTMLElement | string => {
		const row = params.data;
		if (!row) return '';
		const currentUserId = getCurrentUserId();
		const isOwn = currentUserId !== null && row.userID === String(currentUserId);

		const wrap = document.createElement('div');
		wrap.className = 'flex items-center gap-1.5 h-full w-full min-w-0';

		if (isOwn) {
			const pill = document.createElement('span');
			pill.className = 'bg-primary/15 text-primary rounded-full px-2 py-0.5 text-xs font-medium shrink-0';
			pill.textContent = 'you';
			wrap.appendChild(pill);
		} else {
			const name = document.createElement('span');
			name.className = 'truncate text-xs text-foreground';
			name.textContent = row.user?.username ?? 'Member';
			wrap.appendChild(name);
		}

		if (row.privacy === 'PRIVATE') {
			const priv = document.createElement('span');
			priv.className =
				'inline-flex items-center gap-1 rounded bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground shrink-0';
			priv.appendChild(createLockIconSvg());
			const label = document.createElement('span');
			label.textContent = 'Private';
			priv.appendChild(label);
			wrap.appendChild(priv);
		}

		return wrap;
	};
}

/** AG Grid cell renderer for the Review/Notes column: 2-line Charter excerpt or muted dash. */
export function createReviewCellRenderer() {
	return (params: { data?: PerspectivesPageRow }): HTMLElement | string => {
		const row = params.data;
		if (!row) return '';
		const text = stripHtmlToText(row.review ?? row.description);
		const wrap = document.createElement('div');
		wrap.className = 'flex items-center h-full w-full min-w-0 py-1';
		if (!text) {
			const empty = document.createElement('span');
			empty.className = 'text-xs text-muted-foreground';
			empty.textContent = EMPTY_VALUE;
			wrap.appendChild(empty);
			return wrap;
		}
		const excerpt = document.createElement('p');
		excerpt.className =
			'font-serif font-slot-cell text-xs leading-[1.4] text-foreground line-clamp-2 whitespace-normal';
		excerpt.textContent = text;
		wrap.appendChild(excerpt);
		return wrap;
	};
}

/** AG Grid cell renderer for a raw perspective metric (0.0-10.0) or muted dash when unset. */
export function createRawMetricCellRenderer(metric: PerspectiveMetric, extraIndex?: number) {
	return (params: { data?: PerspectivesPageRow }): HTMLElement | string => {
		const row = params.data;
		if (!row) return '';
		const value = getRowMetricValue(row, metric, extraIndex);
		const span = document.createElement('span');
		if (value != null && Number.isFinite(value)) {
			span.className = 'tabular-nums font-medium text-foreground';
			span.textContent = formatRating(value);
		} else {
			span.className = 'text-muted-foreground';
			span.textContent = EMPTY_VALUE;
		}
		return span;
	};
}

/** AG Grid cell renderer for Feelings emojis with hover titles, or muted dash when none. */
export function createFeelingsCellRenderer() {
	return (params: { data?: PerspectivesPageRow }): HTMLElement | string => {
		const row = params.data;
		if (!row) return '';
		const feelings = row.feelings ?? [];
		const wrap = document.createElement('div');
		wrap.className = 'flex items-center gap-1 h-full w-full overflow-hidden';
		if (feelings.length === 0) {
			const empty = document.createElement('span');
			empty.className = 'text-muted-foreground';
			empty.textContent = EMPTY_VALUE;
			wrap.appendChild(empty);
			return wrap;
		}
		const maxShown = 4;
		for (const f of feelings.slice(0, maxShown)) {
			const chip = document.createElement('span');
			chip.className = 'text-sm leading-none';
			chip.textContent = f.emoji;
			chip.title = `${f.label ?? f.emoji} · ${formatRating(f.intensity)}`;
			wrap.appendChild(chip);
		}
		if (feelings.length > maxShown) {
			const more = document.createElement('span');
			more.className = 'text-[11px] text-muted-foreground tabular-nums';
			more.textContent = `+${feelings.length - maxShown}`;
			wrap.appendChild(more);
		}
		return wrap;
	};
}
