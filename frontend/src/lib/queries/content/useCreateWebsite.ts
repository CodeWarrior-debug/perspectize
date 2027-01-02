import { createMutation, useQueryClient } from '@tanstack/svelte-query';
import { toast } from 'svelte-sonner';
import { silentToast } from '#lib/utils/toast.js';
import { goto } from '$app/navigation';
import { graphqlRequest } from '../client';
import { CREATE_CONTENT_FROM_WEBSITE, type CreateContentFromWebsiteResponse } from './index';
import { evictAfterContentCreated } from './contentCreatedEviction';
import { libraryContentHref } from '#lib/utils/contentLinks.js';

export interface UseCreateWebsiteOptions {
	/** Skip the toasts (and the navigation actions on them); the caller shows its own feedback. */
	quiet?: boolean;
}

export function useCreateWebsite(options: UseCreateWebsiteOptions = {}) {
	const queryClient = useQueryClient();
	const notify = options.quiet ? silentToast : toast;

	return createMutation(() => ({
		// Always the authenticated wrapper; the server derives the user from the session.
		mutationFn: async (url: string) =>
			graphqlRequest<CreateContentFromWebsiteResponse>(CREATE_CONTENT_FROM_WEBSITE, {
				input: { website: { url } },
			}),
		onSuccess: (data: CreateContentFromWebsiteResponse) => {
			const result = data?.createContent;
			const content = result?.content;
			const id = content?.id;
			const name = content?.name ?? 'website';
			// Already saved is a success too: say so, and still offer the way to the row.
			const message = result?.alreadyExisted ? `Already saved: ${name}` : `Added: ${name}`;
			notify.success(message, {
				action: id ? { label: 'Go to website', onClick: () => goto(libraryContentHref(id)) } : undefined,
			});
			// Refetch lists instead of prepending: an existing row can come back (no duplicates).
			evictAfterContentCreated(queryClient);
		},
		onError: (err: Error) => {
			console.error('[CreateWebsite] mutation failed:', err);
			const message = err.message.toLowerCase();
			if (message.includes('load failed') || message.includes('failed to fetch')) {
				notify.error('Cannot reach the server. Check your connection and try again.');
			} else if (message.includes('access denied') || message.includes('authentication required')) {
				notify.error('Please sign in to add a website');
			} else {
				notify.error('Failed to add website. Please try again.');
			}
		},
	}));
}
