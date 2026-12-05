import { youtubeChannelHref, type YouTubeChannelRow } from '#lib/utils/contentLinks.js';

/**
 * AG Grid cell renderer for the Channel column. A YouTube row with a channel ID
 * shows the channel name as a link to its channel page (new tab). Every other
 * row, and a row stored before a refresh, shows the name as plain text.
 */
export function channelCellRenderer(params: { value?: string | null; data?: YouTubeChannelRow }): HTMLElement | string {
	const name = params.value ?? '';
	if (!name) return '';

	const span = document.createElement('span');
	const href = params.data ? youtubeChannelHref(params.data) : null;
	if (href) {
		const a = document.createElement('a');
		a.href = href;
		a.target = '_blank';
		a.rel = 'noopener noreferrer';
		a.className = 'text-primary hover:underline';
		a.textContent = name;
		span.appendChild(a);
	} else {
		span.textContent = name;
	}
	return span;
}
