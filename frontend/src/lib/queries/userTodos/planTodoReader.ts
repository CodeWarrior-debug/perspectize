import type { ListPlanTodo } from './myTodosByContent';

/**
 * The reader the Plan cells and the export use. The Library sets it while mounted (one Library at a
 * time) and clears it on teardown; with no reader, every row reads as not yet filled.
 *
 * Kept apart from planTodoCache.ts so the column definitions can import it without a cycle.
 */
export type PlanTodoReader = (contentId: number) => ListPlanTodo[] | undefined;

let activeReader: PlanTodoReader | null = null;

export function setPlanTodoReader(reader: PlanTodoReader | null): void {
	activeReader = reader;
}

export function readPlanTodos(contentId: number): ListPlanTodo[] | undefined {
	return activeReader?.(contentId);
}
