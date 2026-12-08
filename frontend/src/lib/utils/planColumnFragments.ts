/**
 * The fields each Plan column reads beyond the Plan base (PLAN_BASE in
 * `queries/userTodos/planListQuery.ts`). Only these columns add to the list query: the rest read
 * base fields, which the pinned columns, drag-reorder and the phone card list need anyway.
 */
import { columnFragment } from '#lib/queries/fieldSelection/index.js';

export const PLAN_COLUMN_FRAGMENTS = {
	priority: columnFragment(`fragment PlanCol_priority on UserTodo { priority }`),
	startDate: columnFragment(`fragment PlanCol_startDate on UserTodo { startDate }`),
	endDate: columnFragment(`fragment PlanCol_endDate on UserTodo { endDate }`),
	dueDate: columnFragment(`fragment PlanCol_dueDate on UserTodo { dueDate }`),
	privacy: columnFragment(`fragment PlanCol_privacy on UserTodo { privacy }`),
	comments: columnFragment(`fragment PlanCol_comments on UserTodo { comments }`),
} as const;
