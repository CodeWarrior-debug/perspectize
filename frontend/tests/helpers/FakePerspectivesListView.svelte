<script lang="ts">
	/**
	 * FakePerspectivesListView: test double for the breakout grid. Its buttons fire
	 * `onOpenPerspective` with a row owned by the viewer (id 7), by someone else, and one with no content.
	 */
	import type { PerspectivesPageRow } from '#lib/queries/metrics/index.js';

	let { onOpenPerspective }: { onOpenPerspective: (row: PerspectivesPageRow) => void } = $props();

	const base: PerspectivesPageRow = {
		id: '501',
		userID: '7',
		contentID: '42',
		quality: 9000,
		agreement: null,
		importance: null,
		confidence: null,
		like: 'THUMBS_UP',
		review: '<p>A long review worth reading in full.</p>',
		privacy: 'PUBLIC',
		description: null,
		customFields: { clarity: 6500, 'custom:quality': 4200 },
		feelings: null,
		createdAt: '2026-01-01T12:00:00Z',
		updatedAt: '2026-01-01T12:00:00Z',
		user: { id: '7', username: 'me' },
		content: null,
		metricValues: [],
	} as PerspectivesPageRow;
	const theirs = { ...base, id: '502', userID: '8', user: { id: '8', username: 'ada' } } as PerspectivesPageRow;
	const standalone = {
		...theirs,
		id: '503',
		contentID: null,
		review: '<p></p>',
		description: 'Only a description here.',
	} as PerspectivesPageRow;
</script>

<button type="button" onclick={() => onOpenPerspective(base)}>Open my row</button>
<button type="button" onclick={() => onOpenPerspective(theirs)}>Open another member's row</button>
<button type="button" onclick={() => onOpenPerspective(standalone)}>Open a standalone row</button>
