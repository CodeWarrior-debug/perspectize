import { existsSync } from 'node:fs';
import { defineConfig } from 'vitest/config';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { playwright } from '@vitest/browser-playwright';

declare module 'vitest/browser' {
	interface BrowserCommands {
		stubYouTubeThumbnails: (enabled: boolean) => Promise<void>;
	}
}

const youtubeThumbnailUrl = 'https://i.ytimg.com/vi/*/default.jpg';

/**
 * All visual output — screenshots AND video — lands in one folder that is
 * already part of the self-verify workflow (see .docs/VERIFICATION.md), rather
 * than test-results/ or a per-test __screenshots__/ tree.
 *
 * Override on machines where the macOS path doesn't exist (cloud sessions, a
 * Linux checkout):  SV_SCREENSHOTS_DIR=/tmp/shots pnpm run test:browser
 */
const SCREENSHOT_DIR = process.env.SV_SCREENSHOTS_DIR ?? '/Users/jamesjordan/Downloads/screenshots';

/**
 * Video is opt-in so green runs don't pile up .webm files:
 *   VITEST_BROWSER_VIDEO=1 pnpm run test:browser
 *
 * Playwright records WebM natively (via its bundled ffmpeg) — no conversion
 * step. Recording is per browser *context*, not per test, so a run captures
 * every test in the file. Narrow it to the case you actually want to watch:
 *   VITEST_BROWSER_VIDEO=1 pnpm run test:browser -t "sorts rows by views"
 */
const VIDEO_SIZE = { width: 1280, height: 720 };

const recordVideo = process.env.VITEST_BROWSER_VIDEO ? { dir: SCREENSHOT_DIR, size: VIDEO_SIZE } : undefined;

/**
 * Which browser to drive. PW_CHROMIUM_EXECUTABLE wins (cloud containers ship
 * their own Chromium). Otherwise use the installed Google Chrome on macOS, so
 * no separate `playwright install` download is needed. Elsewhere, fall back to
 * Playwright's own Chromium.
 */
const MAC_CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const executablePath = process.env.PW_CHROMIUM_EXECUTABLE ?? (existsSync(MAC_CHROME) ? MAC_CHROME : undefined);

export default defineConfig({
	plugins: [svelte()],
	// Tests run inside the browser, where process.env isn't available. Inject the
	// directory so a test can pass an ABSOLUTE path to page.screenshot(): vitest
	// resolves a custom path against the test file, so only an absolute one
	// escapes tests/browser/ and lands flat in SCREENSHOT_DIR.
	define: {
		__SV_SCREENSHOT_DIR__: JSON.stringify(SCREENSHOT_DIR),
		// This config does not merge vite.config.ts, so the RUM switch is defined here too.
		// Off: browser tests do not record the Library list timing.
		__RUM_TIMING_LIBRARY_LIST__: 'false',
		// Demo mode bypasses Clerk, so components that use the auth facade
		// (AuthShow, useAuthState) can be mounted without a ClerkProvider.
	},
	server: {
		fs: {
			// Vite refuses to serve/write outside the project root by default, which
			// blocks writing captures into the shared screenshots folder. '..' keeps
			// the monorepo root readable (the default this list replaces).
			allow: ['..', SCREENSHOT_DIR],
		},
	},
	resolve: {
		conditions: ['browser'],
		alias: {
			'svelte-clerk': new URL('./tests/browser/mocks/svelte-clerk.ts', import.meta.url).pathname,
			'$app/env': new URL('./tests/browser/mocks/app-environment.ts', import.meta.url).pathname,
			'$app/navigation': new URL('./tests/browser/mocks/app-navigation.ts', import.meta.url).pathname,
			'$app/state': new URL('./tests/browser/mocks/app-state.ts', import.meta.url).pathname,
			'$app/stores': new URL('./tests/browser/mocks/app-stores.ts', import.meta.url).pathname,
		},
	},
	test: {
		name: 'browser',
		include: ['tests/browser/**/*.test.ts'],
		// Failure screenshots are also copied here as attachments; default is a
		// stray frontend/.vitest-attachments/ dir. Keep it in the same folder.
		attachmentsDir: SCREENSHOT_DIR,
		browser: {
			enabled: true,
			commands: {
				async stubYouTubeThumbnails({ page }, enabled: boolean) {
					if (enabled) {
						await page.route(youtubeThumbnailUrl, (route) =>
							route.fulfill({
								contentType: 'image/svg+xml',
								body: '<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>',
							}),
						);
					} else {
						await page.unroute(youtubeThumbnailUrl);
					}
				},
			},
			provider: playwright({
				contextOptions: { recordVideo },
				...(executablePath ? { launchOptions: { executablePath } } : {}),
			}),
			instances: [
				{
					browser: 'chromium',
					// Match VIDEO_SIZE: Playwright scales the page to fit recordVideo.size,
					// and the default (414x896) also clips the 1200px-wide test harness out
					// of any screenshot.
					viewport: VIDEO_SIZE,
					// Catches the default-named captures too (including automatic
					// screenshot-on-failure), so nothing lands in test-results/.
					screenshotDirectory: SCREENSHOT_DIR,
				},
			],
		},
	},
});
