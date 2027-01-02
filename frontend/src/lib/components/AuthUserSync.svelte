<script lang="ts">
	import { useAuthState } from '#lib/auth/useAuthState.js';
	import { queryClient } from '#lib/queries/client.js';
	import { evictAllExceptViewerIndependentQueries } from '#lib/queries/account/index.js';
	import { useMe } from '#lib/queries/users/useMe.svelte.js';
	import { setSelectedUserId, clearUserSelection } from '#lib/stores/userSelection.svelte.js';

	const auth = useAuthState();
	const meState = useMe();

	const clerkUserId = $derived(auth.userId);

	// Tracks the last clerkUserId we reacted to, so we only clear/resync on an
	// actual transition (sign-in, sign-out, or account switch on a shared
	// device) — not on every unrelated re-render.
	let lastSyncedClerkUserId: string | null | undefined = undefined;

	$effect(() => {
		if (!auth.isLoaded) return;
		const currentId = clerkUserId ?? null;
		if (currentId === lastSyncedClerkUserId) return;

		const isInitialResolution = lastSyncedClerkUserId === undefined;
		lastSyncedClerkUserId = currentId;
		// Evict every query except the viewer-independent allowlist, not just the me
		// query, so nothing leaks across accounts on a shared device. The first
		// resolution isn't an account change and nothing user-scoped is cached yet;
		// evicting then would detach queries siblings already started (demo mode has
		// auth loaded at mount, so they'd never recover).
		if (!isInitialResolution) evictAllExceptViewerIndependentQueries(queryClient);

		if (currentId === null) {
			clearUserSelection();
		}
	});

	$effect(() => {
		if (auth.isLoaded && clerkUserId && meState.me) {
			setSelectedUserId(parseInt(meState.me.id, 10));
		}
	});
</script>
