<script lang="ts">
	/**
	 * FakeContentMetricsView: test double for the rollup grid. It exposes two buttons that fire the
	 * `onOpenPerspective` callback the way the real grid's edit icon does: one for an item whose
	 * perspective the server reports as `minePerspectiveID`, one for an item with none.
	 */
	let {
		onOpenPerspective,
	}: {
		onOpenPerspective: (contentId: string, contentName: string, minePerspectiveId: string | null) => void;
	} = $props();
</script>

<button type="button" onclick={() => onOpenPerspective('42', 'Dune', '900')}>Open older perspective</button>
<button type="button" onclick={() => onOpenPerspective('43', 'Bleak', null)}>Open item with no perspective</button>
