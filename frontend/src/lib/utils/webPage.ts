/**
 * Webpage helpers shared by the Add dialog, the Activity grid and the details view.
 * Pure functions only: no reactive state, no network.
 */
import type { ContentItem, WebPageFetch, WebPageMeta, WebPageRole } from '#lib/queries/content/index.js';

/** The roles an adder can pick, in the order the dropdown lists them. */
export const WEB_PAGE_ROLE_OPTIONS: ReadonlyArray<{ value: WebPageRole; label: string }> = [
	{ value: 'BLOG_POST', label: 'Blog post' },
	{ value: 'SESSION_TRANSCRIPT', label: 'Session transcript' },
];

const ROLE_LABELS = new Map<string, string>(WEB_PAGE_ROLE_OPTIONS.map((o) => [o.value, o.label]));

/** One role's label. An unknown value (a later enum the client does not know yet) shows as-is. */
export function webPageRoleLabel(role: string): string {
	return ROLE_LABELS.get(role) ?? role;
}

/**
 * The Type tile: the roles in stored order, joined with a comma. No roles reads as a plain
 * "Webpage", never as unknown: a missing role is an empty list, not a guess.
 */
export function webPageRolesLabel(roles: readonly string[] | null | undefined): string {
	if (!roles || roles.length === 0) return 'Webpage';
	return roles.map(webPageRoleLabel).join(', ');
}

/**
 * What the Add dialog says when the page's details could not be read. Null when the details
 * were read (OK) or there is no fetch yet. Save stays open in every case: a failed read never
 * blocks the add. A missing HTTP status is left out, never printed as "HTTP null".
 */
export function webPageReadNotice(fetch: WebPageFetch | null | undefined): string | null {
	if (!fetch || fetch.status === 'OK') return null;
	const save = 'You can still save the link.';
	switch (fetch.status) {
		case 'BLOCKED':
			return fetch.httpStatus == null
				? `We couldn't read this page's details. ${save}`
				: `We couldn't read this page's details (HTTP ${fetch.httpStatus}). ${save}`;
		case 'NOT_HTML':
			return "This link isn't an HTML page, so there are no details to read. You can still save it.";
		default:
			return `We couldn't read this page's details. ${save}`;
	}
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
 * The pictures to try for a saved page or site, best first: its preview image, then its icon
 * (`/favicon.ico` when none is stored). A caller moves to the next one when a picture fails to load.
 */
export function webImageCandidates(
	url: string | null,
	webPage: { imageUrl?: string | null; faviconUrl?: string | null } | null | undefined,
): Array<{ src: string; isIcon: boolean }> {
	const icon = webPage?.faviconUrl ?? originFavicon(url);
	return [
		...(webPage?.imageUrl ? [{ src: webPage.imageUrl, isIcon: false }] : []),
		...(icon ? [{ src: icon, isIcon: true }] : []),
	];
}

/** The row shape these readers need: the url plus the shaped list payload. */
type WebPageRow = Pick<ContentItem, 'url' | 'webPage'>;

/** The host of a url without `www.`, or null when it does not parse. */
export function webPageHost(url: string | null | undefined): string | null {
	if (!url) return null;
	try {
		return new URL(url).hostname.replace(/^www\./i, '') || null;
	} catch {
		return null;
	}
}

/** Site column: the site name, else the domain, else the url's host. Null only when there is no url at all. */
export function webPageSite(row: WebPageRow): string | null {
	return row.webPage?.siteName || row.webPage?.domain || webPageHost(row.url);
}

/** Published column: the date the page declares, or null (shown as a dash, with a tooltip). */
export function webPagePublished(row: WebPageRow): string | null {
	return row.webPage?.publishedAt || null;
}

/** Roles pills: the stored roles in order. `[]` when there is no metadata (a plain webpage). */
export function webPageRolesOf(row: WebPageRow): WebPageRole[] {
	return row.webPage?.webPageRoles ?? [];
}

/** Labels the source's author gave the page. `[]` when there are none. */
export function webPageLabelsOf(row: WebPageRow): string[] {
	return (row.webPage as { labels?: string[] } | null | undefined)?.labels ?? [];
}

/** Author column: the author the page declares, or null (shown as a dash, never "Unknown"). */
export function webPageAuthor(row: WebPageRow): string | null {
	return row.webPage?.author || null;
}

/**
 * When the page was read, from the details `response` (`fetch.at`), or null. The details modal shows the
 * time, never the fetch status. The list payload does not carry it, so a list-only row returns null.
 */
export function webPageFetchedAt(row: { response?: unknown } | null | undefined): string | null {
	const meta = row?.response as Partial<WebPageMeta> | null | undefined;
	return meta?.fetch?.at || null;
}
