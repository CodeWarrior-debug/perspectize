package postgres

// pgRestrictViolation is the SQLSTATE PostgreSQL 18 reports for a delete blocked
// by ON DELETE RESTRICT; 17 and earlier report a foreign key violation.
const pgRestrictViolation = "23001"

// isBlockedDelete reports whether code means rows still reference the one being
// deleted, on any supported server version.
func isBlockedDelete(code string) bool {
	return code == pgForeignKeyViolation || code == pgRestrictViolation
}
