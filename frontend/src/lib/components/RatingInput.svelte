<script lang="ts">
	import { NO_AUTOFILL } from '#lib/utils/noAutofill.js';
	import ChevronDownIcon from '@lucide/svelte/icons/chevron-down';
	import ChevronUpIcon from '@lucide/svelte/icons/chevron-up';
	import XIcon from '@lucide/svelte/icons/x';
	import { RATING_STEP, RATING_MIN, RATING_MAX, RATING_DEFAULT_DISPLAY } from '#lib/utils/ratings.js';

	/**
	 * RatingInput — compact stepper + progress bar rating component.
	 *
	 * value: storage units (0-10000), or null if unset.
	 * Unset shows a muted em dash placeholder; set shows the value in primary color.
	 * Focus or stepping alone does not set it.
	 */
	let {
		label,
		value = $bindable<number | null>(null),
		name,
		compact = false,
		onRemove,
		trackWidth,
		readOnly = false,
	}: {
		label: string;
		value: number | null;
		name: string;
		compact?: boolean;
		onRemove?: () => void;
		trackWidth?: number;
		/** Shows the stored value with no way to change it. */
		readOnly?: boolean;
	} = $props();

	// A rating is set only when a value is stored; the box never shows a value that isn't saved
	const isSet = $derived(value !== null);

	// Display value in 0-10 scale (what user sees)
	let displayValue = $state(value !== null ? value / 1000 : RATING_DEFAULT_DISPLAY);

	// Keep displayValue in sync when value prop changes (e.g., edit mode population)
	$effect(() => {
		displayValue = value !== null ? value / 1000 : RATING_DEFAULT_DISPLAY;
	});

	// Hold-to-repeat state
	let intervalId: ReturnType<typeof setInterval> | null = null;
	let timeoutId: ReturnType<typeof setTimeout> | null = null;
	let isTouching = false;

	function setDisplay(newDisplay: number) {
		const clamped = Math.max(RATING_MIN, Math.min(RATING_MAX, newDisplay));
		const rounded = Math.round(clamped * 1000) / 1000; // keep 3 decimal places
		displayValue = rounded;
		value = Math.round(rounded * 1000);
	}

	// An unset rating's first step lands on the neutral 5.000 rather than on 4.750 or 5.250,
	// so the first press of either direction starts from the same place for every field.
	function stepDisplay(delta: number) {
		setDisplay(isSet ? displayValue + delta : RATING_DEFAULT_DISPLAY);
	}

	function increment() {
		stepDisplay(RATING_STEP);
	}

	function decrement() {
		stepDisplay(-RATING_STEP);
	}

	function startIncrement(e: MouseEvent | TouchEvent) {
		if (e.type === 'mousedown' && isTouching) return;
		if (e.type === 'touchstart') isTouching = true;
		increment();
		timeoutId = setTimeout(() => {
			intervalId = setInterval(increment, 75);
		}, 300);
	}

	function startDecrement(e: MouseEvent | TouchEvent) {
		if (e.type === 'mousedown' && isTouching) return;
		if (e.type === 'touchstart') isTouching = true;
		decrement();
		timeoutId = setTimeout(() => {
			intervalId = setInterval(decrement, 75);
		}, 300);
	}

	function stopRepeat() {
		if (timeoutId) {
			clearTimeout(timeoutId);
			timeoutId = null;
		}
		if (intervalId) {
			clearInterval(intervalId);
			intervalId = null;
		}
		setTimeout(() => {
			isTouching = false;
		}, 400);
	}

	function handleInputChange(e: Event) {
		const input = e.currentTarget as HTMLInputElement;
		const raw = input.value;
		const parsed = parseFloat(raw);
		// An out-of-range entry is clamped (setDisplay) rather than left in the box: a stray
		// "11" would otherwise stay on screen while native validation silently blocked Save.
		if (!isNaN(parsed)) setDisplay(parsed);
		// Re-sync the box even when the stored value didn't change (e.g. 11 typed over 10).
		input.value = isSet ? displayValue.toFixed(3) : '';
	}

	function handleFocus(e: FocusEvent) {
		// Select the whole number so typing "7" replaces "8.500" instead of editing it into
		// "8.5007". Deferred a frame because the mouseup that follows a click would
		// otherwise collapse the selection again.
		const input = e.currentTarget as HTMLInputElement;
		requestAnimationFrame(() => input.select());
	}

	function handleKeydown(e: KeyboardEvent) {
		// With nothing stored, the native spinner would step the empty box to 1.000 (or 0.000).
		// Start from the neutral 5.000 instead, matching the stepper buttons.
		if (!isSet && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
			e.preventDefault();
			setDisplay(RATING_DEFAULT_DISPLAY);
		}
	}

	function handleProgressBarClick(e: MouseEvent) {
		if (readOnly) return;
		const bar = e.currentTarget as HTMLDivElement;
		const rect = bar.getBoundingClientRect();
		const clickX = e.clientX - rect.left;
		const pct = Math.max(0, Math.min(1, clickX / rect.width));
		const newVal = RATING_MIN + (RATING_MAX - RATING_MIN) * pct;
		setDisplay(newVal);
	}

	/** The slider's keyboard path: the same steps the buttons take, plus the ends. */
	function handleSliderKeydown(e: KeyboardEvent) {
		if (readOnly) return;
		switch (e.key) {
			case 'ArrowUp':
			case 'ArrowRight':
				e.preventDefault();
				stepDisplay(RATING_STEP);
				break;
			case 'ArrowDown':
			case 'ArrowLeft':
				e.preventDefault();
				stepDisplay(-RATING_STEP);
				break;
			case 'Home':
				e.preventDefault();
				setDisplay(RATING_MIN);
				break;
			case 'End':
				e.preventDefault();
				setDisplay(RATING_MAX);
				break;
		}
	}

	function clearRating() {
		value = null;
		displayValue = RATING_DEFAULT_DISPLAY;
	}

	// Progress bar percentage
	const percentage = $derived(isSet ? (displayValue / RATING_MAX) * 100 : 50);

	// Progress bar color based on value
	const barColor = $derived(() => {
		if (!isSet) return 'color-mix(in srgb, var(--color-muted-foreground) 35%, transparent)';
		if (displayValue > 7) return 'var(--color-rating-positive)';
		if (displayValue >= 3) return 'var(--color-rating-neutral)';
		return 'var(--color-rating-negative)';
	});

	// Number display color: muted text while unset (readable in every theme), primary once set
	const numberColor = $derived(isSet ? 'var(--color-primary)' : 'var(--color-muted-foreground)');
</script>

<div class="relative flex flex-col items-center" class:space-y-1.5={!compact} class:space-y-1={compact}>
	<!-- Label -->
	<label for={name} class="text-xs font-medium text-center text-muted-foreground">
		{label}
	</label>

	<!-- Stepper row -->
	<div class="flex items-center justify-center">
		<div class="inline-flex items-center gap-1.5 relative">
			{#if !readOnly}
				<!-- Decrement button -->
				<button
					type="button"
					onmousedown={startDecrement}
					onmouseup={stopRepeat}
					onmouseleave={stopRepeat}
					ontouchstart={startDecrement}
					ontouchend={stopRepeat}
					class="flex min-w-7 min-h-7 items-center justify-center rounded-md transition-opacity hover:opacity-70 select-none text-muted-foreground"
					aria-label="Decrease {label}"
				>
					<ChevronDownIcon class="size-3.5" strokeWidth={2} />
				</button>
			{/if}

			<!-- Number input -->
			<input
				{...NO_AUTOFILL}
				id={name}
				{name}
				type="number"
				disabled={readOnly}
				min={RATING_MIN}
				max={RATING_MAX}
				step="any"
				value={isSet ? displayValue.toFixed(3) : ''}
				placeholder="—"
				onchange={handleInputChange}
				onfocus={handleFocus}
				onkeydown={handleKeydown}
				class="h-6 text-center bg-transparent border-none outline-none font-mono text-sm font-medium placeholder:text-muted-foreground [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
				style="width: 60px; color: {numberColor};"
				aria-label="{label} rating"
			/>

			{#if !readOnly}
				<!-- Increment button -->
				<button
					type="button"
					onmousedown={startIncrement}
					onmouseup={stopRepeat}
					onmouseleave={stopRepeat}
					ontouchstart={startIncrement}
					ontouchend={stopRepeat}
					class="flex min-w-7 min-h-7 items-center justify-center rounded-md transition-opacity hover:opacity-70 select-none text-muted-foreground"
					aria-label="Increase {label}"
				>
					<ChevronUpIcon class="size-3.5" strokeWidth={2} />
				</button>
			{/if}

			<!-- Clear button (X) — shown only when a value is stored and no onRemove handler -->
			{#if !readOnly && !onRemove && isSet}
				<button
					type="button"
					onclick={clearRating}
					class="absolute -top-[14px] -left-[18px] flex size-6 items-center justify-center transition-opacity hover:opacity-70 text-destructive"
					aria-label="Clear {label} rating"
				>
					<XIcon class="size-3" strokeWidth={1.25} />
				</button>
			{/if}
		</div>
	</div>

	<!-- Remove field button (X) — pinned to the field's top-left corner, so it stays attached to this field at every width -->
	{#if onRemove && !readOnly}
		<button
			type="button"
			onclick={onRemove}
			class="hover-tooltip flex items-center justify-center bg-card border border-border rounded-full shadow-sm text-muted-foreground hover:opacity-70 transition-opacity z-10"
			style="position: absolute; top: -8px; left: -8px; width: 24px; height: 24px;"
			aria-label="Remove {label}"
			data-tooltip="Remove {label}"
		>
			<XIcon class="size-2.5" strokeWidth={3} />
		</button>
	{/if}

	<!-- Rating slider. The 4 px track keeps its look; the 24 px hit area around it is the
	     control, so a finger can hit it and assistive technology can read and move it. -->
	<div
		role="slider"
		tabindex={readOnly ? -1 : 0}
		aria-label="{label} slider"
		aria-valuemin={RATING_MIN}
		aria-valuemax={RATING_MAX}
		aria-valuenow={isSet ? Number(displayValue.toFixed(3)) : undefined}
		aria-valuetext={isSet ? displayValue.toFixed(3) : 'unset'}
		aria-disabled={readOnly}
		onclick={handleProgressBarClick}
		onkeydown={handleSliderKeydown}
		class={['mx-auto flex h-6 items-center justify-center', !readOnly && 'cursor-pointer']}
		style="width: {trackWidth ?? 90}px;"
	>
		<div class="h-1 w-full rounded-full overflow-hidden" style="background-color: var(--color-muted);">
			<div
				class="h-full transition-all duration-300 ease-out"
				style="width: {percentage}%; background-color: {barColor()};"
			></div>
		</div>
	</div>
</div>
