import type { UserTodoItem } from '#lib/queries/userTodos/index.js';

/**
 * The content's name, else the free-text name, else a placeholder.
 *
 * Kept apart from `plan-grid-config.ts`, which owns the plan grid's column definitions and
 * imports the cell renderer that also needs this label.
 */
export function planContentLabel(todo: Pick<UserTodoItem, 'content' | 'name'>): string {
	return todo.content?.name || todo.name || 'Untitled';
}
