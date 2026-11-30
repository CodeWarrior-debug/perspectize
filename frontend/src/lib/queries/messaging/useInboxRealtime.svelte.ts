import { useQueryClient } from '@tanstack/svelte-query';
import { createInboxStream } from '#lib/messaging/useInboxStream.svelte.js';
import { streamIdle, watchStreamIdle } from '#lib/messaging/streamIdle.svelte.js';

/**
 * Keeps the realtime inbox stream open while the app is active. Call once during component init
 * from a component that stays mounted for the signed-in session.
 *
 * The single idle timer for all realtime streams (inbox and thread) is started here too.
 */
export function useInboxRealtime() {
	const queryClient = useQueryClient();
	const stream = createInboxStream(queryClient);

	$effect(() => watchStreamIdle(queryClient));

	$effect(() => {
		if (streamIdle.paused) return;
		stream.start();
		return () => stream.stop();
	});
}
