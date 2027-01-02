import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/svelte';
import ShortcutHelp from '#lib/components/ShortcutHelp.svelte';
import { isIosDevice } from '#lib/utils/shortcutLink.js';

const state = vi.hoisted(() => ({ url: null as string | null, ios: true }));
vi.mock('#lib/utils/shortcutLink.js', async (importOriginal) => {
	const actual = await importOriginal<typeof import('#lib/utils/shortcutLink.js')>();
	return {
		get IOS_SHORTCUT_URL() {
			return state.url;
		},
		isIosDevice: (...args: Parameters<typeof actual.isIosDevice>) =>
			args.length ? actual.isIosDevice(...args) : state.ios,
	};
});

const LINK = 'https://www.icloud.com/shortcuts/abc123';

describe('ShortcutHelp', () => {
	beforeEach(() => {
		state.url = null;
		state.ios = true;
	});

	it('renders nothing until the Shortcut link is set', () => {
		render(ShortcutHelp);
		expect(screen.queryByTestId('shortcut-help')).not.toBeInTheDocument();
	});

	it('renders nothing on a non-iOS device even with the link set', () => {
		state.url = LINK;
		state.ios = false;
		render(ShortcutHelp);
		expect(screen.queryByTestId('shortcut-help')).not.toBeInTheDocument();
	});

	it('shows the steps and the install link on iOS once the link is set', () => {
		state.url = LINK;
		render(ShortcutHelp);
		expect(screen.getByRole('link', { name: /add the shortcut/i })).toHaveAttribute('href', LINK);
		const steps = screen.getAllByRole('listitem');
		expect(steps).toHaveLength(3);
		expect(steps[1]).toHaveTextContent(/choose “Add to Perspectize”/);
	});
});

describe('isIosDevice', () => {
	const ua = {
		iphone: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15',
		macSafari: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15',
		windows: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
	};

	it.each([
		['iPhone', ua.iphone, 5, true],
		['iPad in desktop mode (Mac agent, touch)', ua.macSafari, 5, true],
		['MacBook (Mac agent, no touch)', ua.macSafari, 0, false],
		['Windows touch laptop', ua.windows, 10, false],
	])('%s → %s', (_name, userAgent, maxTouchPoints, expected) => {
		expect(isIosDevice({ userAgent, maxTouchPoints })).toBe(expected);
	});

	it('is false without a navigator', () => {
		expect(isIosDevice(null)).toBe(false);
	});
});
