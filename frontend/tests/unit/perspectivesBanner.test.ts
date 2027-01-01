import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/svelte';
import ContentBanner from '#lib/components/ContentBanner.svelte';

const video = {
	id: '7',
	name: 'A talk',
	url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
	contentType: 'YOUTUBE_VIDEO',
};

describe('ContentBanner', () => {
	it('shows the picture, title, detail line and date', () => {
		const { container } = render(ContentBanner, {
			props: { content: video, detail: 'YouTube Video · Ada', trailing: 'Jan 2026' },
		});
		expect(container.querySelector('img')?.getAttribute('src')).toContain('dQw4w9WgXcQ');
		for (const text of ['A talk', 'YouTube Video · Ada', 'Jan 2026']) {
			expect(screen.getByText(text)).toBeInTheDocument();
		}
	});

	it('opens details when given onOpen', async () => {
		const onOpen = vi.fn();
		render(ContentBanner, { props: { content: video, onOpen } });
		await fireEvent.click(screen.getByRole('button', { name: /A talk/ }));
		expect(onOpen).toHaveBeenCalled();
	});

	it('links to the source when given href, and is plain text with neither', () => {
		render(ContentBanner, { props: { content: video, href: video.url } });
		expect(screen.getByRole('link', { name: /A talk/ })).toHaveAttribute('href', video.url);
		const { container } = render(ContentBanner, { props: { content: { ...video, name: 'Plain' } } });
		expect(container.querySelector('a, button')).toBeNull();
	});

	it('leaves the picture out when told to', () => {
		const { container } = render(ContentBanner, { props: { content: video, picture: false } });
		expect(container.querySelector('img')).toBeNull();
	});
});
