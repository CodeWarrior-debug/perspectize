<script lang="ts">
	/**
	 * FakePerspectiveEditor: test double for PerspectivePopover.svelte. It records the content and
	 * the existing perspective the workspace opened it with, so a test can tell an edit from a
	 * blank create form without the real form's query client and Clerk context.
	 */
	let {
		contentId,
		contentName,
		existingPerspective = null,
		readOnly = false,
		byline = '',
	}: {
		contentId: number;
		contentName: string;
		existingPerspective?: { id: string; review?: string | null } | null;
		readOnly?: boolean;
		byline?: string;
		open?: boolean;
		onClose?: () => void;
	} = $props();
</script>

<div
	data-testid="fake-perspective-editor"
	data-content-id={contentId}
	data-existing-id={existingPerspective?.id ?? ''}
	data-readonly={readOnly}
>
	{readOnly ? 'Viewing' : 'Editing'}
	{contentName}
	{byline}
	{existingPerspective?.review ?? ''}
</div>
