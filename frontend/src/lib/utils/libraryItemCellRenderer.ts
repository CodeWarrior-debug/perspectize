import { descriptorFor } from '#lib/contentTypes/registry.js';
import { extractVideoIdFromUrl, movieResponse } from './formatting';
import { authorCellText, bookResponse, openLibraryCoverUrl } from './bookFormatting';
import {
	BIBLE_PASSAGE_ICON_SVG_SCALABLE,
	BIBLE_ICON_WRAPPER_CLASS,
	BIBLE_ICON_LABEL_CLASS,
	BIBLE_ICON_LEFT_CLASS,
	BIBLE_ICON_RIGHT_CLASS,
	bibleIconLabelLines,
} from './icons';
import { passageIconLabels } from './bible';

/**
 * Every Item-cell image sits in one fixed slot (40 wide, 42 tall = the poster
 * height), centered both ways, so titles line up across types: a 16:9 video
 * thumbnail and the passage icon are 40x32, a 2:3 poster is 28x42 with side
 * padding. Change the slot here, not per type.
 */
function thumbSlot(child: HTMLElement): HTMLElement {
	const slot = document.createElement('div');
	slot.className = 'flex h-[42px] w-10 flex-none items-center justify-center';
	slot.appendChild(child);
	return slot;
}

/**
 * Bible passage variant of the Item cell: an icon tile instead of a thumbnail
 * (no image request), the reference (`name`) as the title, and — once someone
 * has set a display title — that title as primary text with the reference as
 * a subtitle (AN Q23).
 */
function renderPassageCell(opts: {
	id: string | number;
	name: string;
	url: string | null;
	displayTitle?: string | null;
	verseStartID?: number | null;
	verseEndID?: number | null;
	onOpenDetails?: (contentId: string) => void;
}): HTMLElement {
	const { id, name, url, displayTitle, verseStartID, verseEndID, onOpenDetails } = opts;

	const cell = document.createElement('div');
	cell.className = 'group/cell flex h-full w-full items-center gap-2 px-2.5 py-[3px] cursor-pointer';
	cell.addEventListener('click', () => onOpenDetails?.(String(id)));

	const iconBox = document.createElement('div');
	iconBox.dataset.testid = 'item-thumb';
	// No tile background: the book sits on the row's own colour, like a poster or thumbnail.
	iconBox.className = 'flex h-8 w-10 flex-none items-center justify-center rounded text-primary';
	iconBox.addEventListener('click', (e) => {
		e.stopPropagation();
		if (url) window.open(url, '_blank', 'noopener,noreferrer');
	});

	const book = document.createElement('div');
	book.className = BIBLE_ICON_WRAPPER_CLASS;
	book.innerHTML = BIBLE_PASSAGE_ICON_SVG_SCALABLE;
	const { left, right } = passageIconLabels({ verseStartID, verseEndID });
	for (const [text, side] of [
		[left, BIBLE_ICON_LEFT_CLASS],
		[right, BIBLE_ICON_RIGHT_CLASS],
	]) {
		if (!text) continue;
		const label = document.createElement('span');
		const { lines, sizeClass } = bibleIconLabelLines(text);
		label.className = `${BIBLE_ICON_LABEL_CLASS} ${side} ${sizeClass}`;
		for (const line of lines) {
			const lineEl = document.createElement('span');
			lineEl.textContent = line;
			label.appendChild(lineEl);
		}
		book.appendChild(label);
	}
	iconBox.appendChild(book);

	const textWrap = document.createElement('div');
	textWrap.className = 'min-w-0 flex-1 text-left whitespace-normal';

	const title = document.createElement('div');
	title.dataset.testid = 'item-title';
	title.className = `${displayTitle ? 'line-clamp-1' : 'line-clamp-2'} font-slot-cell font-[family-name:var(--font-family-serif)] text-[13px] leading-[1.5] text-foreground decoration-primary/30 group-hover/cell:underline`;
	title.textContent = displayTitle || name;
	textWrap.appendChild(title);

	if (displayTitle) {
		const subtitle = document.createElement('div');
		subtitle.dataset.testid = 'item-subtitle';
		subtitle.className = 'line-clamp-1 text-[11px] leading-[1.5] text-muted-foreground';
		subtitle.textContent = name;
		textWrap.appendChild(subtitle);
	}

	cell.appendChild(thumbSlot(iconBox));
	cell.appendChild(textWrap);
	return cell;
}

/**
 * Movie variant of the Item cell: TMDB poster (small, 2:3) beside the title with
 * the release year as a subtitle. Poster click opens the TMDB page, cell click
 * opens the details modal. No poster (or no `movie`/`response`) leaves a plain tile.
 */
function renderMovieCell(opts: {
	id: string | number;
	name: string;
	url: string | null;
	movie?: unknown;
	response?: unknown;
	onOpenDetails?: (contentId: string) => void;
}): HTMLElement {
	const { id, name, url, movie, response, onOpenDetails } = opts;
	const m = movieResponse({ contentType: 'MOVIE', movie, response });

	const cell = document.createElement('div');
	cell.className = 'group/cell flex h-full w-full items-center gap-2 px-2.5 py-[3px] cursor-pointer';
	cell.addEventListener('click', () => onOpenDetails?.(String(id)));

	const thumb = document.createElement('div');
	thumb.dataset.testid = 'item-thumb';
	thumb.className = 'h-[42px] w-7 flex-none overflow-hidden rounded bg-muted';
	thumb.addEventListener('click', (e) => {
		e.stopPropagation();
		if (url) window.open(url, '_blank', 'noopener,noreferrer');
	});
	if (m?.posterPath) {
		const img = document.createElement('img');
		img.src = `https://image.tmdb.org/t/p/w92${m.posterPath}`;
		img.alt = '';
		img.className = 'h-full w-full object-cover';
		img.onerror = () => img.remove();
		thumb.appendChild(img);
	}

	const textWrap = document.createElement('div');
	textWrap.className = 'min-w-0 flex-1 text-left whitespace-normal';
	const title = document.createElement('div');
	title.dataset.testid = 'item-title';
	title.className =
		'line-clamp-1 font-slot-cell font-[family-name:var(--font-family-serif)] text-[13px] leading-[1.5] text-foreground decoration-primary/30 group-hover/cell:underline';
	title.textContent = name;
	textWrap.appendChild(title);
	if (m?.year) {
		const subtitle = document.createElement('div');
		subtitle.dataset.testid = 'item-subtitle';
		subtitle.className = 'line-clamp-1 text-[11px] leading-[1.5] text-muted-foreground';
		subtitle.textContent = String(m.year);
		textWrap.appendChild(subtitle);
	}

	cell.appendChild(thumbSlot(thumb));
	cell.appendChild(textWrap);
	return cell;
}

/**
 * Book variant of the Item cell: the Open Library cover (small, fitted, never cropped) beside the
 * title, with the author as a subtitle. Cover click opens the Open Library work in a new tab, cell
 * click opens the details modal. No cover leaves a grey slot; no author leaves no subtitle.
 */
function renderBookCell(opts: {
	id: string | number;
	name: string;
	url: string | null;
	book?: unknown;
	response?: unknown;
	onOpenDetails?: (contentId: string) => void;
}): HTMLElement {
	const { id, name, url, book, response, onOpenDetails } = opts;
	const row = { contentType: 'BOOK', book, response };
	const coverUrl = openLibraryCoverUrl(bookResponse(row)?.coverId, 'S');
	const author = authorCellText(row);

	const cell = document.createElement('div');
	cell.className = 'group/cell flex h-full w-full items-center gap-2 px-2.5 py-[3px] cursor-pointer';
	cell.addEventListener('click', () => onOpenDetails?.(String(id)));

	const thumb = document.createElement('div');
	thumb.dataset.testid = 'item-thumb';
	// Book covers vary in aspect, so they are fitted, not cropped. The grey slot shows only with no cover.
	thumb.className = coverUrl
		? 'h-[42px] w-7 flex-none overflow-hidden rounded'
		: 'h-[42px] w-7 flex-none overflow-hidden rounded bg-muted';
	thumb.addEventListener('click', (e) => {
		e.stopPropagation();
		if (url) window.open(url, '_blank', 'noopener,noreferrer');
	});
	if (coverUrl) {
		const img = document.createElement('img');
		img.src = coverUrl;
		img.alt = '';
		img.className = 'h-full w-full object-contain';
		img.onerror = () => img.remove();
		thumb.appendChild(img);
	}

	const textWrap = document.createElement('div');
	textWrap.className = 'min-w-0 flex-1 text-left whitespace-normal';
	const title = document.createElement('div');
	title.dataset.testid = 'item-title';
	title.className =
		'line-clamp-1 font-slot-cell font-[family-name:var(--font-family-serif)] text-[13px] leading-[1.5] text-foreground decoration-primary/30 group-hover/cell:underline';
	title.textContent = name;
	textWrap.appendChild(title);
	if (author) {
		const subtitle = document.createElement('div');
		subtitle.dataset.testid = 'item-subtitle';
		subtitle.className = 'line-clamp-1 text-[11px] leading-[1.5] text-muted-foreground';
		subtitle.textContent = author;
		textWrap.appendChild(subtitle);
	}

	cell.appendChild(thumbSlot(thumb));
	cell.appendChild(textWrap);
	return cell;
}

/** `/favicon.ico` on the page's own origin, or null when the URL is not http(s). */
function originFavicon(url: string | null): string | null {
	if (!url) return null;
	try {
		const u = new URL(url);
		if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
		return `${u.origin}/favicon.ico`;
	} catch {
		return null;
	}
}

/**
 * Webpage variant of the Item cell: a picture in the fixed slot (no play overlay: a page is not a
 * video), the page title beside it. The picture is the page's preview image when it has one, else
 * the site's icon. Pages saved by an import carry no stored icon, so the icon falls back to
 * `/favicon.ico` on the page's origin. A failed preview image drops to the icon; a failed icon
 * leaves the slot blank. Images load without a referrer, like the Add dialog's preview image.
 */
function renderWebPageCell(opts: {
	id: string | number;
	name: string;
	url: string | null;
	imageUrl: string | null;
	faviconUrl: string | null;
	onOpenDetails?: (contentId: string) => void;
}): HTMLElement {
	const { id, name, url, imageUrl, onOpenDetails } = opts;
	const faviconUrl = opts.faviconUrl ?? originFavicon(url);

	const cell = document.createElement('div');
	cell.className = 'group/cell flex h-full w-full items-center gap-2 px-2.5 py-[3px] cursor-pointer';
	cell.addEventListener('click', () => onOpenDetails?.(String(id)));

	const tile = document.createElement('div');
	tile.dataset.testid = 'item-thumb';
	tile.className = 'flex h-8 w-10 flex-none items-center justify-center overflow-hidden rounded bg-muted';
	tile.addEventListener('click', (e) => {
		e.stopPropagation();
		if (url) window.open(url, '_blank', 'noopener,noreferrer');
	});

	const showFavicon = () => {
		if (!faviconUrl) return;
		const icon = document.createElement('img');
		icon.src = faviconUrl;
		icon.alt = '';
		icon.referrerPolicy = 'no-referrer';
		icon.loading = 'lazy';
		icon.className = 'h-4 w-4 object-contain';
		icon.onerror = () => icon.remove();
		tile.appendChild(icon);
	};

	if (imageUrl) {
		const img = document.createElement('img');
		img.src = imageUrl;
		img.alt = '';
		img.referrerPolicy = 'no-referrer';
		img.loading = 'lazy';
		img.className = 'h-full w-full object-cover';
		img.onerror = () => {
			img.remove();
			showFavicon();
		};
		tile.appendChild(img);
	} else {
		showFavicon();
	}

	const title = document.createElement('div');
	title.dataset.testid = 'item-title';
	title.className =
		'line-clamp-2 min-w-0 flex-1 whitespace-normal text-left font-slot-cell font-[family-name:var(--font-family-serif)] text-[13px] leading-[1.5] text-foreground decoration-primary/30 group-hover/cell:underline';
	title.textContent = name;

	cell.appendChild(thumbSlot(tile));
	cell.appendChild(title);
	return cell;
}

export interface LibraryItemCellRendererParams {
	data?: {
		id: string | number;
		name: string;
		url: string | null;
		contentType?: string;
		displayTitle?: string | null;
		verseStartID?: number | null;
		verseEndID?: number | null;
		movie?: unknown;
		book?: unknown;
		response?: unknown;
		webPage?: { imageUrl?: string | null; faviconUrl: string | null } | null;
	};
	context?: { onOpenDetails?: (contentId: string) => void };
}

const PLAY_ICON_SVG = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#ffffff" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polygon points="5 3 19 12 5 21 5 3"></polygon></svg>`;

/**
 * AG Grid cell renderer for the Item column: a small thumbnail (click ->
 * open video in a new tab) beside a 2-line title (click -> open the details
 * modal). Two independent click zones.
 *
 * Layout intentionally matches the pre-redesign Item cell (small thumbnail,
 * title to its right) — only the click-zone split, hover-to-watch overlay,
 * and details-modal behavior are new. See docs/superpowers/plans/
 * 2026-09-02-activity-item-column-redesign.md for the original (stacked,
 * larger-thumbnail) version this replaced, and CLAUDE.md's AG Grid gotcha
 * for why `whitespace-normal` below is required.
 */
export function libraryItemCellRenderer(params: LibraryItemCellRendererParams): HTMLElement | string {
	if (!params.data) return '';

	const { id, name, url, contentType, displayTitle, verseStartID, verseEndID, movie, book, response, webPage } =
		params.data;
	const onOpenDetails = params.context?.onOpenDetails;
	const descriptor = descriptorFor(contentType);

	if (contentType === 'WEB_PAGE') {
		return renderWebPageCell({
			id,
			name,
			url,
			imageUrl: webPage?.imageUrl ?? null,
			faviconUrl: webPage?.faviconUrl ?? null,
			onOpenDetails,
		});
	}

	if (contentType === 'BIBLE_PASSAGE') {
		return renderPassageCell({ id, name, url, displayTitle, verseStartID, verseEndID, onOpenDetails });
	}

	if (contentType === 'MOVIE') {
		return renderMovieCell({ id, name, url, movie, response, onOpenDetails });
	}

	if (contentType === 'BOOK') {
		return renderBookCell({ id, name, url, book, response, onOpenDetails });
	}

	// No native `title` attribute here (or on the thumbnail below) — the column's
	// context.tooltipSpec popover already shows details on cell hover, and a
	// native title attribute on top of that shows two overlapping tooltip boxes.
	const cell = document.createElement('div');
	cell.className = 'group/cell flex h-full w-full items-center gap-2 px-2.5 py-[3px] cursor-pointer';
	cell.addEventListener('click', () => {
		onOpenDetails?.(String(id));
	});

	const thumbWrap = document.createElement('div');
	thumbWrap.dataset.testid = 'item-thumb';
	thumbWrap.className = 'group/thumb relative h-8 w-10 flex-none overflow-hidden rounded bg-muted';
	thumbWrap.addEventListener('click', (e) => {
		e.stopPropagation();
		if (url) window.open(url, '_blank', 'noopener,noreferrer');
	});

	// Small display size — use the low-res thumbnail (matches the original,
	// pre-redesign cell) rather than hqdefault, which is overkill at 40x32.
	const videoId = extractVideoIdFromUrl(url);
	if (videoId) {
		const img = document.createElement('img');
		img.src = `https://i.ytimg.com/vi/${videoId}/default.jpg`;
		img.alt = '';
		img.className = 'h-full w-full object-cover';
		img.onerror = () => img.remove(); // thumbnail unavailable — fall back to the plain bg-muted block
		thumbWrap.appendChild(img);
	}

	const overlay = document.createElement('div');
	overlay.className =
		'pointer-events-none absolute inset-0 flex items-center justify-center bg-[rgba(23,23,23,0.55)] opacity-0 transition-opacity group-hover/thumb:opacity-100';
	overlay.innerHTML = PLAY_ICON_SVG;
	thumbWrap.appendChild(overlay);

	// leading-[1.5] (rather than a tighter value) plus a real rowHeight margin
	// in grid-theme.ts's `GRID_THEME_PARAMS.rowHeight` is what keeps descenders
	// (g/y/p/q/j) on the clamped second line from being clipped by the row's
	// own overflow:hidden — a tight line-height/row-height pairing clips
	// even though line-clamp itself only ever cuts whole lines, not glyphs.
	const title = document.createElement('div');
	title.dataset.testid = 'item-title';
	title.className =
		'line-clamp-2 min-w-0 flex-1 whitespace-normal text-left font-slot-cell font-[family-name:var(--font-family-serif)] text-[13px] leading-[1.5] text-foreground decoration-primary/30 group-hover/cell:underline';
	title.textContent = name;

	// A type that is not a video (a claim, a website) has no thumbnail to play, so its title takes the whole cell.
	if (descriptor.isVideo) cell.appendChild(thumbSlot(thumbWrap));
	cell.appendChild(title);

	return cell;
}
