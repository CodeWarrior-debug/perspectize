<script lang="ts">
	import { QueryClientProvider } from '@tanstack/svelte-query';
	import { queryClient } from '#lib/queries/client.js';
	import AuthUserSync from '#lib/components/AuthUserSync.svelte';
	import AuthShow from '#lib/components/auth/AuthShow.svelte';
	import MessagingWidget from '#lib/components/messaging/MessagingWidget.svelte';

	// The slice of +layout.svelte that matters for demo-mode sign-in: auth sync
	// mounted next to the signed-in tree, all under one QueryClient. No Clerk
	// provider — in demo mode there isn't one. It must be the app's singleton
	// client, as in the layout: AuthUserSync evicts that one, so a separate client
	// here would never see an eviction.
</script>

<QueryClientProvider client={queryClient}>
	<AuthUserSync />
	<AuthShow when="signed-in">
		<MessagingWidget />
	</AuthShow>
</QueryClientProvider>
