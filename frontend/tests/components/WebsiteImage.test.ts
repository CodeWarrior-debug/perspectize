import { describe, it, expect, afterEach } from 'vitest';
import { render, cleanup, fireEvent } from '@testing-library/svelte';
import WebsiteImage from '#lib/components/webpage/WebsiteImage.svelte';

const IMAGE = 'https://example.com/og.png';
const ICON = 'https://example.com/icon.png';

const row = (webPage: { imageUrl: string | null; faviconUrl: string | null } | null, url = 'https://example.com/') =>
	({ contentType: 'WEBSITE', url, webPage }) as never;

const mount = (data: never) => render(WebsiteImage, { props: { row: data } });
const img = (container: HTMLElement) => container.querySelector('img');
const glyph = (container: HTMLElement) => container.querySelector('svg');

describe('WebsiteImage', () => {
	afterEach(cleanup);

	it("shows the site's preview image when it has one", () => {
		const { container } = mount(row({ imageUrl: IMAGE, faviconUrl: ICON }));
		expect(img(container)?.getAttribute('src')).toBe(IMAGE);
		expect(img(container)?.getAttribute('referrerpolicy')).toBe('no-referrer');
		expect(glyph(container)).toBeNull();
	});

	it('shows the favicon when there is no preview image', () => {
		const { container } = mount(row({ imageUrl: null, faviconUrl: ICON }));
		expect(img(container)?.getAttribute('src')).toBe(ICON);
	});

	it('falls back to /favicon.ico on the origin when none is stored', () => {
		const { container } = mount(row(null, 'https://example.com/about'));
		expect(img(container)?.getAttribute('src')).toBe('https://example.com/favicon.ico');
	});

	it('steps down from image to favicon to the folder glyph as each fails to load', async () => {
		const { container } = mount(row({ imageUrl: IMAGE, faviconUrl: ICON }));
		await fireEvent.error(img(container)!);
		expect(img(container)?.getAttribute('src')).toBe(ICON);
		await fireEvent.error(img(container)!);
		expect(img(container)).toBeNull();
		expect(glyph(container)).not.toBeNull();
	});

	it('shows the folder glyph when there is no url to look at', () => {
		const { container } = mount(row(null, ''));
		expect(img(container)).toBeNull();
		expect(glyph(container)).not.toBeNull();
	});

	it('starts again from the top when given another site', async () => {
		const view = mount(row({ imageUrl: null, faviconUrl: ICON }));
		await fireEvent.error(img(view.container)!);
		await view.rerender({ row: row({ imageUrl: IMAGE, faviconUrl: null }) });
		expect(img(view.container)?.getAttribute('src')).toBe(IMAGE);
	});
});
