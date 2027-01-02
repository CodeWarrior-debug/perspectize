import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/svelte';
import AssistantMount from '#lib/components/assistant/AssistantMount.svelte';

const { me, registerWebMCP } = vi.hoisted(() => ({
	me: { canPreview: false },
	registerWebMCP: vi.fn(async () => 0),
}));
vi.mock('#lib/queries/users/useMe.svelte.js', () => ({ useMe: () => me }));
vi.mock('#lib/assistant/webmcp', () => ({ registerWebMCP }));

describe('AssistantMount', () => {
	beforeEach(() => {
		registerWebMCP.mockClear();
	});

	it('shows the panel and registers the browser tools for testers and above', async () => {
		me.canPreview = true;
		render(AssistantMount, { props: { panel: true, webmcp: true } });
		expect(await screen.findByTestId('assistant-toggle')).toBeTruthy();
		await waitFor(() => expect(registerWebMCP).toHaveBeenCalledOnce());
	});

	it('mounts nothing for everyone else, even with both flags on', async () => {
		me.canPreview = false;
		render(AssistantMount, { props: { panel: true, webmcp: true } });
		// The first test loaded the modules, so a wrong mount would show well within this wait.
		await new Promise((r) => setTimeout(r, 50));
		expect(screen.queryByTestId('assistant-toggle')).toBeNull();
		expect(registerWebMCP).not.toHaveBeenCalled();
	});

	it('mounts nothing when both flags are off', async () => {
		me.canPreview = true;
		render(AssistantMount, { props: { panel: false, webmcp: false } });
		await new Promise((r) => setTimeout(r, 50));
		expect(screen.queryByTestId('assistant-toggle')).toBeNull();
		expect(registerWebMCP).not.toHaveBeenCalled();
	});
});
