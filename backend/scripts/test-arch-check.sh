#!/usr/bin/env bash
# test-arch-check.sh — PURPOSE: prove arch-check.sh never reports ok when it could not read the
# linter's result. Feeds it a stand-in linter (ARCH_LINT_BIN) with canned output.
# READ-ONLY: writes only to a temp dir. Usage: scripts/test-arch-check.sh (needs jq).
set -u
cd "$(dirname "$0")/.." || exit 2
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
fails=0

cat >"$tmp/lint" <<'EOF'
#!/usr/bin/env bash
cat "$FAKE_OUTPUT"
exit "$FAKE_EXIT"
EOF
chmod +x "$tmp/lint"

# payload <deps> <deepscan> <omitted> <has-warnings>
payload() {
	printf '{"Type":"models.Check","Payload":{"ExecutionWarnings":[],"ArchHasWarnings":%s,"ArchWarningsDeps":%s,"ArchWarningsNotMatched":[],"ArchWarningsDeepScan":%s,"OmittedCount":%s}}\n' "$4" "$1" "$2" "$3"
}

# check <name> <linter output> <linter exit> <expected: ok|fail> <text the output must contain>
check() {
	printf '%s' "$2" >"$tmp/out"
	got="$(FAKE_OUTPUT="$tmp/out" FAKE_EXIT="$3" ARCH_LINT_BIN="$tmp/lint" scripts/arch-check.sh 2>&1)"
	rc=$?
	verdict=ok
	[ "$rc" -eq 0 ] || verdict=fail
	if [ "$verdict" = "$4" ] && grep -qF -- "$5" <<<"$got"; then
		echo "pass: $1"
	else
		echo "FAIL: $1 (exit $rc)"
		echo "$got" | head -20
		fails=1
	fi
}

deep="[{\"Gate\":{\"ComponentName\":\"services\",\"MethodName\":\"NewThing\",\"Definition\":{\"File\":\"$PWD/internal/core/services/thing.go\",\"Line\":3}},\"Dependency\":{\"ComponentName\":\"repo-postgres\",\"Name\":\"postgres.ThingRepo\",\"Injection\":{\"File\":\"$PWD/cmd/server/main.go\",\"Line\":9}}}]"

check "deep-scan warning is reported" "$(payload '[]' "$deep" 0 true)" 1 fail \
	"services | cmd/server/main.go | deepscan: repo-postgres postgres.ThingRepo into NewThing"
check "unparseable output fails" "not json" 1 fail "could not read go-arch-lint output"
check "unknown warning shape fails" "$(payload '[]' '["surprise"]' 0 true)" 1 fail "could not read go-arch-lint output"
check "error payload fails" '{"Type":"models.Error","Payload":{"Error":"boom"}}' 1 fail "could not read go-arch-lint output"
check "empty output fails" "" 0 fail "could not read go-arch-lint output"
check "linter crash fails" "$(payload '[]' '[]' 0 false)" 2 fail "go-arch-lint failed"
check "omitted warnings fail" "$(payload '[]' '[]' 4 true)" 1 fail "omitted 4 warnings"
check "failure exit with nothing reported fails" "$(payload '[]' '[]' 0 false)" 1 fail "go-arch-lint failed"

exit "$fails"
