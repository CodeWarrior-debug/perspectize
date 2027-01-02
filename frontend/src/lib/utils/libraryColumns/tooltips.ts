import type { CellCtx, ColTooltipSpec } from '#lib/utils/tooltipSpec.js';
import { SOURCE_DATA_EXPIRED_GRID_HINT } from '#lib/utils/sourceDataExpiry.js';
import {
	authorValueGetter,
	bookAuthors,
	ratingTooltip,
	ratingValueGetter,
	readersTooltip,
	readersValueGetter,
} from '#lib/utils/bookFormatting.js';
import {
	formatCountExact,
	castTooltipItems,
	castTooltipCopyValues,
	boxOfficeTooltip,
	boxOfficeValueGetter,
	vsBudgetTooltip,
	vsBudgetValueGetter,
	tmdbScoreTooltip,
	tmdbScoreValueGetter,
	durationTooltip,
	durationValueGetter,
	contentTags,
	synopsisValueGetter,
	formatMoneyExact,
	budgetValueGetter,
	formatDate,
	formatClaimDate,
} from '#lib/utils/formatting.js';
import {
	webPageAuthor,
	webPageLabelsOf,
	webPagePublished,
	webPageRoleLabel,
	webPageRolesOf,
	webPageSite,
} from '#lib/utils/webPage.js';

/** Hover popover specs for the Library columns, referenced by each column definition. */
export const TIP = {
	perspectize: false,
	item: {
		text: (c: CellCtx) => c.data?.name ?? '',
		copyValue: (c: CellCtx) => c.data?.name ?? '',
	},
	category: {
		text: (c: CellCtx) => c.data?.primaryCategory?.label ?? '',
		copyValue: (c: CellCtx) => c.data?.primaryCategory?.label ?? '',
	},
	duration: {
		emptyText: 'No duration',
		text: (c: CellCtx) => durationTooltip({ data: c.data }),
		copyValue: (c: CellCtx) => durationValueGetter({ data: c.data }),
	},
	views: {
		text: (c: CellCtx) =>
			c.data?.sourceDataExpired ? SOURCE_DATA_EXPIRED_GRID_HINT : formatCountExact(c.data?.viewCount ?? null),
		copyValue: (c: CellCtx) => c.data?.viewCount,
	},
	likes: {
		text: (c: CellCtx) =>
			c.data?.sourceDataExpired ? SOURCE_DATA_EXPIRED_GRID_HINT : formatCountExact(c.data?.likeCount ?? null),
		copyValue: (c: CellCtx) => c.data?.likeCount,
	},
	tags: { mode: 'multi', emptyText: 'No tags', items: (c: CellCtx) => contentTags(c.data) ?? [] },
	cast: {
		mode: 'multi',
		emptyText: 'No cast or directors',
		items: (c: CellCtx) => castTooltipItems(c.data),
		itemCopyValues: (c: CellCtx) => castTooltipCopyValues(c.data),
	},
	boxOffice: {
		text: (c: CellCtx) => boxOfficeTooltip({ data: c.data }),
		copyValue: (c: CellCtx) => boxOfficeValueGetter({ data: c.data }),
	},
	vsBudget: {
		text: (c: CellCtx) => vsBudgetTooltip({ data: c.data }),
		copyValue: (c: CellCtx) => vsBudgetValueGetter({ data: c.data }),
	},
	tmdbScore: {
		text: (c: CellCtx) => tmdbScoreTooltip({ data: c.data }),
		copyValue: (c: CellCtx) => tmdbScoreValueGetter({ data: c.data }),
	},
	author: {
		mode: 'multi',
		emptyText: 'No author',
		items: (c: CellCtx) => bookAuthors(c.data).map((a) => a.name),
		copyValue: (c: CellCtx) => authorValueGetter({ data: c.data }),
	},
	rating: {
		text: (c: CellCtx) => ratingTooltip({ data: c.data }),
		copyValue: (c: CellCtx) => ratingValueGetter({ data: c.data }),
	},
	readers: {
		text: (c: CellCtx) => readersTooltip({ data: c.data }),
		copyValue: (c: CellCtx) => readersValueGetter({ data: c.data }),
	},
	budget: {
		text: (c: CellCtx) => formatMoneyExact(budgetValueGetter({ data: c.data })),
		copyValue: (c: CellCtx) => budgetValueGetter({ data: c.data }),
	},
	webSite: {
		emptyText: 'No site',
		text: (c: CellCtx) => webPageSite(c.data) ?? '',
		copyValue: (c: CellCtx) => webPageSite(c.data),
	},
	webPublished: {
		emptyText: 'No published date',
		text: (c: CellCtx) => {
			const iso = webPagePublished(c.data);
			return iso ? formatDate(iso) : '';
		},
		copyValue: (c: CellCtx) => webPagePublished(c.data),
	},
	webRoles: {
		mode: 'multi',
		emptyText: 'No role set',
		items: (c: CellCtx) => webPageRolesOf(c.data).map(webPageRoleLabel),
	},
	webLabels: {
		mode: 'multi',
		emptyText: 'No labels',
		items: (c: CellCtx) => webPageLabelsOf(c.data),
	},
	webAuthor: {
		emptyText: 'No author',
		text: (c: CellCtx) => webPageAuthor(c.data) ?? '',
		copyValue: (c: CellCtx) => webPageAuthor(c.data),
	},
	synopsis: { emptyText: 'No synopsis', text: (c: CellCtx) => synopsisValueGetter({ data: c.data }) ?? '' },
	// Claim dates: show the formatted day, copy the raw YYYY-MM-DD the backend stores.
	effectiveDate: {
		emptyText: 'No effective date',
		text: (c: CellCtx) => {
			const raw = c.data?.customFields?.effectiveDate;
			return raw ? formatClaimDate(raw) : '';
		},
		copyValue: (c: CellCtx) => c.data?.customFields?.effectiveDate ?? null,
	},
	evaluateBy: {
		emptyText: 'No evaluate-by date',
		text: (c: CellCtx) => {
			const raw = c.data?.customFields?.evaluateBy;
			return raw ? formatClaimDate(raw) : '';
		},
		copyValue: (c: CellCtx) => c.data?.customFields?.evaluateBy ?? null,
	},
	description: { emptyText: 'No description', text: (c: CellCtx) => c.data?.description ?? '' },
} satisfies Record<string, ColTooltipSpec>;
