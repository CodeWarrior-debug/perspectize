import type { LengthDisplay } from '#lib/queries/content/index.js';
import { gql } from 'graphql-request';

/**
 * Backend cap on `perspectives(first: Int)` (see backend/schema.graphql /
 * perspective_service.go). The default is 10 -- every consumer of
 * LIST_PERSPECTIVES_BY_USER/LIST_PERSPECTIVES_BY_CONTENT must pass an explicit
 * `first` (this constant), or content/users with more than 10 perspectives
 * silently lose data: the +/glasses "already rated" affordance, the Compare
 * user picker, and onboarding's perspective counts all read past the cutoff
 * as "no perspective".
 */
export const MAX_PERSPECTIVES_PER_LIST = 100;

/** Prefix of the placeholder id useCreatePerspective gives its optimistic row
 *  until the server returns the real one. */
export const OPTIMISTIC_PREFIX = 'optimistic-';

/** True for an optimistic row's placeholder id — not yet addressable by id on the server. */
export function isOptimisticId(id: string | null | undefined): boolean {
	return typeof id === 'string' && id.startsWith(OPTIMISTIC_PREFIX);
}

export interface FeelingEntry {
	emoji: string;
	label: string | null;
	intensity: number;
	note: string | null;
}

export interface PerspectiveItem {
	id: string;
	userID: string;
	contentID: string | null;
	quality: number | null;
	agreement: number | null;
	importance: number | null;
	confidence: number | null;
	like: string | null;
	review: string | null;
	privacy: string;
	description: string | null;
	primaryPerspectiveID: string | null;
	relatedPerspectiveIDs: number[] | null;
	customFields: Record<string, unknown> | null;
	feelings: FeelingEntry[] | null;
	createdAt: string;
	updatedAt: string;
}

export interface CreatePerspectiveResponse {
	createPerspective: PerspectiveItem;
}

export interface UpdatePerspectiveResponse {
	updatePerspective: PerspectiveItem;
}

export interface DeletePerspectiveResponse {
	deletePerspective: boolean;
}

export interface ListPerspectivesByUserResponse {
	perspectives: {
		items: PerspectiveItem[];
	};
}

const PERSPECTIVE_FIELDS = gql`
	fragment PerspectiveFields on Perspective {
		id
		userID
		contentID
		quality
		agreement
		importance
		confidence
		like
		review
		privacy
		description
		primaryPerspectiveID
		relatedPerspectiveIDs
		customFields
		feelings {
			emoji
			label
			intensity
			note
		}
		createdAt
		updatedAt
	}
`;

// Both mutations return the full row so the caller can patch the cached
// ListPerspectivesByUser result in place (optimistic insert/edit reconciled
// with the server id + timestamps) instead of refetching the whole list.
export const CREATE_PERSPECTIVE = gql`
	${PERSPECTIVE_FIELDS}
	mutation CreatePerspective($input: CreatePerspectiveInput!) {
		createPerspective(input: $input) {
			...PerspectiveFields
		}
	}
`;

export const UPDATE_PERSPECTIVE = gql`
	${PERSPECTIVE_FIELDS}
	mutation UpdatePerspective($input: UpdatePerspectiveInput!) {
		updatePerspective(input: $input) {
			...PerspectiveFields
		}
	}
`;

// Owner-only on the server (@auth @owner directive, an actor check in
// PerspectiveService.Delete, and a user_id-scoped DELETE in the repository), so
// the UI hiding the button for non-owners is a courtesy, not the enforcement.
export const DELETE_PERSPECTIVE = gql`
	mutation DeletePerspective($id: ID!) {
		deletePerspective(id: $id)
	}
`;

export const LIST_PERSPECTIVES_BY_USER = gql`
	${PERSPECTIVE_FIELDS}
	query ListPerspectivesByUser($userID: IntID, $first: Int) {
		perspectives(filter: { userID: $userID }, first: $first) {
			items {
				...PerspectiveFields
			}
		}
	}
`;

export interface PerspectiveByIdResponse {
	/** Nullable on the server: an unknown id, or another viewer's private row, reads as null. */
	perspectiveByID: PerspectiveItem | null;
}

// One perspective by id, for the editor to open an older row the viewer's capped list omits.
export const PERSPECTIVE_BY_ID = gql`
	${PERSPECTIVE_FIELDS}
	query PerspectiveByID($id: ID!) {
		perspectiveByID(id: $id) {
			...PerspectiveFields
		}
	}
`;

export interface ListPerspectivesByContentResponse {
	perspectives: {
		// `user` comes from the server on fetch; rows patched in by the
		// create/update hooks (own rows only) don't carry it.
		items: (PerspectiveItem & { user?: { id: string; username: string } | null })[];
	};
}

// Compare page: every perspective on one content row, public + viewer's own
// private (the backend's default RestrictToPublicOrOwner authorization does
// this scoping server-side — this is the whole privacy-gating enforcement
// point, no client-side filtering needed on top of it).
export const LIST_PERSPECTIVES_BY_CONTENT = gql`
	${PERSPECTIVE_FIELDS}
	query ListPerspectivesByContent($contentID: IntID, $first: Int) {
		perspectives(filter: { contentID: $contentID }, first: $first) {
			items {
				...PerspectiveFields
				# Batched server-side; replaces downloading the whole users table
				# just to label the Compare picker.
				user {
					id
					username
				}
			}
		}
	}
`;
