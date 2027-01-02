import { MediaQuery } from 'svelte/reactivity';

export interface SheetState {
	open: boolean;
	setOpen: (next: boolean) => void;
	onClose: () => void;
}

/**
 * The phone bottom sheet as a history entry: the browser Back button closes it
 * instead of leaving the page. Returns the phone MediaQuery for the caller's layout.
 *
 * While the sheet is open on a phone, one entry is pushed. Back closes the sheet
 * (`setOpen(false)` then `onClose()`). Any other close (the sheet's own controls,
 * or the parent clearing `open`) removes that entry with `history.back()`, so no
 * dead step is left in the stack.
 *
 * The pushed entry copies the current `history.state`: SvelteKit reads its
 * navigation index from there, so Back to the page is not treated as a route
 * navigation. The cleanup only pops when the top entry still carries this
 * module's marker, so a navigation that pushed its own entry is never undone.
 *
 * `sheet` is read inside the effect, so the component's current `open` and
 * `onClose` are always the ones used. Call from a component's init.
 */
export function useSheetHistory(sheet: () => SheetState) {
	const isMobile = new MediaQuery('(max-width: 639px)');

	$effect(() => {
		if (!sheet().open || !isMobile.current) return;

		history.pushState({ ...history.state, sheetHistory: true }, '');

		let poppedByBack = false;
		const onPopState = () => {
			poppedByBack = true;
			const current = sheet();
			current.setOpen(false);
			current.onClose();
		};
		window.addEventListener('popstate', onPopState);

		return () => {
			window.removeEventListener('popstate', onPopState);
			if (!poppedByBack && history.state?.sheetHistory) history.back();
		};
	});

	return isMobile;
}
