import { themeBalham } from '@ag-grid-community/theming';
import { GEIST_SEMIBOLD_ADVANCE_EM } from './grid-header-metrics';

/**
 * AG Grid theme params for the Activity table. Colours are token references, not hex, so the
 * grid follows the theme picker (presets and custom themes) like the rest of the app. AG Grid
 * emits each param as a CSS custom property, so `var(--color-*)` resolves at paint time.
 * Row zebra/hover come from `deriveTheme`'s row tokens (opaque, so hover is identical on odd
 * and even rows).
 */
export const GRID_THEME_PARAMS = {
	fontFamily: "'Geist', system-ui, sans-serif",
	fontSize: 14,
	headerFontWeight: 600,
	headerBackgroundColor: 'var(--color-muted)',
	headerTextColor: 'var(--color-foreground)',
	headerColumnBorder: false,
	backgroundColor: 'var(--color-background)',
	foregroundColor: 'var(--color-foreground)',
	borderColor: 'var(--color-border)',
	accentColor: 'var(--color-primary)',
	// Balham's chrome tint also paints tooltips, the tab bar and the side bar; left at its default it
	// stays a fixed cool grey whatever the theme.
	chromeBackgroundColor: 'var(--color-muted)',
	invalidColor: 'var(--color-destructive)',
	oddRowBackgroundColor: 'var(--color-row-alt)',
	rowHoverColor: 'var(--color-row-hover)',
	selectedRowBackgroundColor: 'var(--color-row-hover)',
	columnHoverColor: 'transparent',
	headerColumnResizeHandleColor: 'var(--color-border)',
	// 49px = a 2-line, 13px/1.5-leading title (39px of text) + the cell's py-[3px] padding (6px)
	// = 45px, plus a ~4px safety margin. A tighter margin clips descenders (g/y/p/q/j) on the
	// second line via the row's own overflow:hidden, even though line-clamp itself only cuts
	// whole lines. Trimmed from 64px (~9px margin) so more rows fit above the fold on small
	// desktop screens (e.g. an 11" MacBook Air). See CLAUDE.md's AG Grid gotcha.
	rowHeight: 49,
	headerHeight: 36,
	listItemHeight: 24,
} as const;

/** Params whose value is a colour — the ones that must never be hard-coded. */
export const GRID_COLOR_PARAM_KEYS = Object.keys(GRID_THEME_PARAMS).filter((k) => /Color$/.test(k));

/**
 * Quieter Activity headers: 11px labels in the muted-foreground token, which `deriveTheme` picks to
 * pass AA text contrast on `--color-muted` (the header background) in every preset. The uppercase
 * and letter-spacing half lives in app.css under `.activity-grid`: they are not theme params.
 */
export const LIBRARY_HEADER_PARAMS = {
	headerFontSize: 11,
	headerTextColor: 'var(--color-muted-foreground)',
} as const;

/**
 * The Activity table's theme: Balham's tighter 4px spacing (Quartz uses 8px) under the shared
 * token-driven params. Row and header heights are fixed by the params above, so the gain is
 * horizontal only: cell and header padding halve (16px -> 8px), which untruncates the movie
 * view's "Genre" / "Rated" / "Released" headers and some channel names. Descender margin, hover,
 * zebra and every preset stay as they were (see the PR for the measurements). The Plan grid also
 * uses `themeBalham` with the shared params, without the Activity header tweaks.
 */
export const LIBRARY_GRID_THEME = themeBalham.withParams(GRID_THEME_PARAMS).withParams(LIBRARY_HEADER_PARAMS);

/**
 * How the Activity header label is set beyond the theme params. app.css applies these under
 * `.activity-grid .ag-header-cell-text`; they are not theme params, so they're mirrored here for
 * the width measurement, and `tests/unit/gridHeaderWidth.test.ts` checks the two agree.
 */
export interface HeaderTextCase {
	/** `text-transform: uppercase` on the label. */
	uppercase: boolean;
	/** `letter-spacing` on the label, in em. */
	letterSpacingEm: number;
}

export const LIBRARY_HEADER_TEXT_CASE: HeaderTextCase = { uppercase: true, letterSpacingEm: 0.06 };

/**
 * Horizontal space, in px, that AG Grid draws around a header label in the Activity grid, read
 * from the theme itself so it follows any change to `spacing` / `iconSize` / `headerFontSize`:
 *
 *   [pad] label [gap] sort-arrow [gap] filter-funnel [pad]
 *
 * - `fontSize`: the header font size (`headerFontSize`, or `fontSize` when it only refers to it).
 * - `padding`: header cell padding on each side (`cellHorizontalPadding` = spacing * 2 * scale).
 * - `sort`: the label's flex gap (spacing) + the arrow icon. app.css drops AG Grid's extra
 *   padding-left on the arrow, so it sits one gap from its label rather than two.
 * - `sortOrder`: the multi-sort number AG Grid draws before the arrow once two or more columns are
 *   sorted: the label's flex gap (spacing) + the widest digit in the header font. The picker caps
 *   sorts at five (gridUrlState's MAX_SORT_COLUMNS), so one digit is always enough.
 * - `filter`: the gap app.css adds between the label and the funnel (spacing) + the funnel icon.
 * - `uppercase` / `letterSpacingEm`: how app.css sets the label (see HeaderTextCase).
 *
 * `headerMinWidth` (grid-header-width.ts) adds these to the label's measured width, so a column at its
 * minimum still shows its whole heading, its sort arrow and its funnel without overlap.
 */
export interface HeaderChrome extends HeaderTextCase {
	fontSize: number;
	padding: number;
	sort: number;
	sortOrder: number;
	filter: number;
}

/** Advance (em) of the widest digit in the header font: the sort-order number is one digit. */
const WIDEST_DIGIT_EM = Math.max(...[...'0123456789'].map((d) => GEIST_SEMIBOLD_ADVANCE_EM[d.charCodeAt(0) - 32]));

export function headerChrome(
	theme: { getParams(): Record<string, unknown> } = LIBRARY_GRID_THEME,
	textCase: HeaderTextCase = { uppercase: false, letterSpacingEm: 0 },
): HeaderChrome {
	const p = theme.getParams();
	const num = (key: string): number => {
		const v = p[key];
		if (typeof v === 'number') return v;
		// A param can be a reference to another one, e.g. Quartz's headerFontSize = { ref: 'fontSize' }.
		if (v && typeof v === 'object' && typeof (v as { ref?: unknown }).ref === 'string') {
			return num((v as { ref: string }).ref);
		}
		throw new Error(`grid theme param ${key} is not a number: ${JSON.stringify(v)}`);
	};
	const spacing = num('spacing');
	const iconSize = num('iconSize');
	const headerFontSize = num('headerFontSize');
	return {
		fontSize: headerFontSize,
		padding: spacing * 2 * num('cellHorizontalPaddingScale'),
		sort: spacing + iconSize,
		sortOrder: spacing + WIDEST_DIGIT_EM * headerFontSize,
		filter: spacing + iconSize,
		...textCase,
	};
}

/** The Activity grid's header chrome, computed once. */
export const LIBRARY_HEADER_CHROME: HeaderChrome = headerChrome(LIBRARY_GRID_THEME, LIBRARY_HEADER_TEXT_CASE);

/** The Plan grid's theme: the shared params on the base theme, with headers in the default case. */
export const PLAN_GRID_THEME = themeBalham.withParams(GRID_THEME_PARAMS);

/** The Plan grid's header chrome, computed once. */
export const PLAN_HEADER_CHROME: HeaderChrome = headerChrome(PLAN_GRID_THEME);
