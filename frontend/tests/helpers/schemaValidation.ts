import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { buildSchema, isObjectType, parse, validate, type GraphQLSchema } from 'graphql';

// The backend schema is split across two files; messaging.graphql extends Query and
// Mutation, which buildSchema accepts when both are in one document. Vitest runs from
// frontend/, so the files are one level up. Tests using this helper read outside
// frontend/ and must be excluded from the Stryker sandbox run (vitest.config.stryker.ts).
const SCHEMA_FILES = ['schema.graphql', 'messaging.graphql'];

let schema: GraphQLSchema | undefined;

function backendSchema(): GraphQLSchema {
	schema ??= buildSchema(
		SCHEMA_FILES.map((file) => readFileSync(resolve(process.cwd(), '..', 'backend', file), 'utf8')).join('\n'),
	);
	return schema;
}

/** Validates a GraphQL document against the backend schema; `[]` means valid. */
export function validateAgainstSchema(document: string): readonly string[] {
	return validate(backendSchema(), parse(document)).map((error) => error.message);
}

/** The field names of a backend object type, e.g. every field a `Content` row could select. */
export function schemaTypeFieldNames(typeName: string): string[] {
	const type = backendSchema().getType(typeName);
	if (!isObjectType(type)) throw new Error(`${typeName} is not an object type in the backend schema`);
	return Object.keys(type.getFields());
}
