<script module lang="ts">
	// Same head start as the Library route's own module script: begin downloading the table
	// while Clerk loads, so the hop from `/` to /content-library doesn't add a serial chunk fetch.
	import('#lib/components/library/ContentLibrary.svelte').catch(() => {});
</script>

<script lang="ts">
	import { onMount } from 'svelte';
	import { afterNavigate, goto } from '$app/navigation';
	import { page } from '$app/state';
	import { LIBRARY_PATH } from '#lib/utils/contentLinks.js';
	import { carryLibraryLoadToLibrary, takeLandingBegan } from '#lib/rum/libraryListLoadState.js';

	// The root layout renders this page only for signed-in visitors (guests see GuestLanding at `/`),
	// so this sends just them on to the Library. Query and hash carry over, so old Activity links
	// such as `/?open=<id>` or a filtered `/?f.type=movie` still land on the same view.
	// A timing record that `/` began carries over this hop, so the Library's load continues it. A
	// `/` load that began none (the Library was mounted) carries nothing.
	const toLibrary = () => {
		if (__RUM_TIMING_LIBRARY_LIST__ && takeLandingBegan()) carryLibraryLoadToLibrary();
		void goto(`${LIBRARY_PATH}${page.url.search}${page.url.hash}`, { replace: true });
	};

	// onMount covers the first visit: the layout mounts this page behind the Clerk gate, after the
	// first navigation has finished, so afterNavigate gets no call on mount.
	onMount(toLibrary);

	// afterNavigate covers a later navigation that lands on `/` while this page stays mounted. Right
	// after a modal sign-in, Clerk navigates to its afterSignIn URL (`/`), which cancels the forward
	// onMount started; without this the page stays blank.
	afterNavigate(toLibrary);
</script>
