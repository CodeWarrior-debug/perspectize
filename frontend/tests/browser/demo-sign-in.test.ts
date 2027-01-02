/**
 * Demo-mode sign-in, in a REAL browser.
 *
 * Regression: in demo mode auth is loaded at mount, so AuthUserSync used to call
 * queryClient.clear() on its first resolution — after sibling queries had
 * already started — which detached them. The messaging launcher (gated on the
 * `me` query) then never rendered for a signed-in persona, and `Me` was sent twice.
 *
 * Run: pnpm run test:browser --browser.headless=true
 */
import { render } from 'vitest-browser-svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { page } from 'vitest/browser';

import DemoSignedInHarness from './fixtures/DemoSignedInHarness.svelte';
import { demoSession } from '#lib/auth/demo.svelte.js';
import { queryClient } from '#lib/queries/client.js';

// Demo mode is a build-time flag read when #lib/auth loads. Hoisted so it is set
// before the imports above evaluate; each browser test file gets its own page, so
// it doesn't leak into other files. (Not a config `define`: that would leak into
// the unit project too.)
vi.hoisted(() => vi.stubEnv('VITE_DEMO_MODE', 'true'));

const onboarding = { version: 1, displayNextSession: false, completedAt: '2026-01-01T00:00:00Z' };
const ME: Record<string, object> = {
	alice: { id: '3', username: 'alice_demo', role: 'DEFAULT', onboarding },
	ben: { id: '4', username: 'ben_demo', role: 'DEFAULT', onboarding },
};
// Alice has an unread thread, so the launcher shows a badge; Ben has none.
const THREADS: Record<string, object[]> = {
	alice: [{ id: 't1', unreadCount: 3, muted: false, lastMessageAt: '2026-01-01T00:00:00Z', participants: [] }],
	ben: [],
};

let operations: string[];
/** Each request's operation and the persona whose demo token it carried. */
let requests: { op: string; persona: string }[];

beforeEach(() => {
	operations = [];
	requests = [];
	vi.stubGlobal(
		'fetch',
		vi.fn(async (_url: unknown, init?: RequestInit) => {
			const { operationName } = JSON.parse(String(init?.body ?? '{}')) as { operationName?: string };
			operations.push(operationName ?? '');
			const persona = (new Headers(init?.headers).get('authorization') ?? '').replace('Bearer demo.', '');
			requests.push({ op: operationName ?? '', persona });
			const data = operationName === 'Me' ? { me: ME[persona] ?? null } : { messageThreads: THREADS[persona] ?? [] };
			return new Response(JSON.stringify({ data }), {
				status: 200,
				headers: { 'content-type': 'application/json' },
			});
		}),
	);
	demoSession.signInAs('alice');
});

afterEach(() => {
	demoSession.signOut();
	vi.unstubAllGlobals();
	// The harness uses the app's singleton client, which outlives each test.
	queryClient.clear();
});

describe('demo-mode sign-in', () => {
	it('shows the messaging launcher for a signed-in persona and fetches `me` once', async () => {
		render(DemoSignedInHarness);

		await expect.element(page.getByRole('button', { name: 'Open messages' })).toBeVisible();
		expect(operations.filter((op) => op === 'Me')).toHaveLength(1);
	});

	// An in-page sign-in (sign out, then sign in again without a reload) is an account change, so
	// AuthUserSync evicts the cache while the newly mounted signed-in tree's `me` query is in flight.
	it('shows the messaging launcher after signing in without a page reload', async () => {
		demoSession.signOut();
		render(DemoSignedInHarness);
		await expect.element(page.getByRole('button', { name: 'Open messages' })).not.toBeInTheDocument();

		demoSession.signInAs('alice');

		await expect.element(page.getByRole('button', { name: 'Open messages' })).toBeVisible();
		await expect.poll(() => operations.includes('ListMessageThreads'), { timeout: 5000 }).toBe(true);
	});

	// Switching accounts in place keeps the signed-in tree mounted, so its queries stay observed
	// through the eviction. The new account's threads must replace the old account's.
	it("replaces the previous account's threads when switching accounts in place", async () => {
		render(DemoSignedInHarness);
		await expect.element(page.getByTestId('fab-unread')).toHaveTextContent('3');

		demoSession.signInAs('ben');

		await expect
			.poll(() => requests.some((r) => r.op === 'ListMessageThreads' && r.persona === 'ben'), { timeout: 5000 })
			.toBe(true);
		await expect.element(page.getByRole('button', { name: 'Open messages' })).toBeVisible();
		await expect.element(page.getByTestId('fab-unread')).not.toBeInTheDocument();
	});

	// Signing out is an account change too. The eviction refetches queries that are still observed,
	// so the signed-in tree's queries must not refetch without a token on the way out.
	it('sends no signed-in request after signing out', async () => {
		render(DemoSignedInHarness);
		await expect.element(page.getByRole('button', { name: 'Open messages' })).toBeVisible();
		await expect.poll(() => operations.includes('ListMessageThreads'), { timeout: 5000 }).toBe(true);
		const before = requests.length;

		demoSession.signOut();

		await expect.element(page.getByRole('button', { name: 'Open messages' })).not.toBeInTheDocument();
		await new Promise((resolve) => setTimeout(resolve, 500));
		expect(requests.slice(before)).toEqual([]);
	});
});
