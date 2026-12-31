import { useQueryClient } from '@tanstack/svelte-query';
import { createThreadStream } from '#lib/messaging/useThreadStream.svelte.js';
import { streamIdle } from '#lib/messaging/streamIdle.svelte.js';

/**
 * Opens the realtime stream for the thread on screen: presence and typing. A new stream replaces
 * the previous one when the thread or the signed-in user changes, and it is not opened while the
 * idle timer has paused streaming.
 *
 * Call during component init. Read `current` from the template; it is null until the first stream
 * opens.
 */
export function useThreadRealtime(threadId: () => string, myUserId: () => string) {
	const queryClient = useQueryClient();

	let stream = $state<ReturnType<typeof createThreadStream> | null>(null);
	// Not $state: read and written only by the effect below. `stream` is the reactive copy the
	// template reads.
	let currentStream: ReturnType<typeof createThreadStream> | null = null;

	$effect(() => {
		const id = threadId();
		const me = myUserId();
		if (!me || streamIdle.paused) return;
		currentStream?.stop();
		const nextStream = createThreadStream({ queryClient, getThreadId: () => id, myUserId: me });
		nextStream.start();
		currentStream = nextStream;
		stream = nextStream;
		return () => nextStream.stop();
	});

	return {
		get current() {
			return stream;
		},
	};
}
