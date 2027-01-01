import { describe, it, expect } from 'vitest';
import {
	LIST_USERS,
	ME,
	type User,
	type UsersResponse,
	type Me,
} from '#lib/queries/users/index.js';

describe('User Queries', () => {
	describe('Type exports', () => {
		it('exports User interface', () => {
			const user: User = { id: '1', username: 'test' };
			expect(user).toBeDefined();
		});

		it('exports UsersResponse interface', () => {
			const response: UsersResponse = { users: [{ id: '1', username: 'test' }] };
			expect(response).toBeDefined();
		});

		it('exports Me interface with a role and onboarding', () => {
			const me: Me = {
				id: '1',
				username: 'admin',
				role: 'ADMIN',
				onboarding: { version: 0, displayNextSession: true, completedAt: null },
			};
			expect(me.role).toBe('ADMIN');
			expect(me.onboarding.displayNextSession).toBe(true);
		});
	});

	describe('ME', () => {
		it('is exported as a string containing the Me query', () => {
			expect(typeof ME).toBe('string');
			expect(ME).toContain('query Me');
		});

		it('requests id, username, role, and onboarding fields', () => {
			expect(ME).toContain('id');
			expect(ME).toContain('username');
			expect(ME).toContain('role');
			expect(ME).toContain('onboarding');
			expect(ME).toContain('displayNextSession');
			expect(ME).toContain('completedAt');
		});
	});

	describe('LIST_USERS', () => {
		it('is exported as a string', () => {
			expect(typeof LIST_USERS).toBe('string');
		});

		it('contains the users query', () => {
			expect(LIST_USERS).toContain('query ListUsers');
			expect(LIST_USERS).toContain('users');
		});

		it('requests id and username fields only', () => {
			expect(LIST_USERS).toContain('id');
			expect(LIST_USERS).toContain('username');
			expect(LIST_USERS).not.toContain('email');
		});

		it('does not request unnecessary timestamp fields', () => {
			expect(LIST_USERS).not.toContain('createdAt');
			expect(LIST_USERS).not.toContain('updatedAt');
		});
	});
});
