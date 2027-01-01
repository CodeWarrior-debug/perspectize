#!/usr/bin/env bash
# Dead-code gate: a file, export or dependency is live only with a non-test user
# (CODING_STANDARDS.md -> Dead code). Wraps knip; knip.json keeps tests out of the project.
#
#   deadcode-check.sh            fail on a finding not in .deadcode-baseline.txt, and on a baseline
#                                entry that no longer occurs
#   deadcode-check.sh --update   rewrite the baseline from the current code
#
# A finding is keyed on kind | file | name (no line number, so edits above it don't re-surface it).
# The baseline may only shrink: the check also fails if it has a line that origin/main's does not.
# knip is pinned by pnpm-lock.yaml. Needs jq.
set -u
export LC_ALL=C
cd "$(dirname "$0")/.." || exit 2
baseline=.deadcode-baseline.txt

raw="$(mktemp)"
current="$(mktemp)"
before="$(mktemp)"
trap 'rm -f "$raw" "$current" "$before"' EXIT

# KNIP_OUTPUT: a file holding knip's JSON report, for the tests. A failed or unreadable run must
# stop here: comparing a partial result with the baseline could report ok.
if [ -n "${KNIP_OUTPUT:-}" ]; then
	cp "$KNIP_OUTPUT" "$raw" || exit 2
else
	pnpm exec knip --reporter json --no-exit-code >"$raw" || { echo "FAIL knip did not run"; exit 2; }
fi
jq -r '
	if (.issues | type) == "array" then . else error("no issues list") end
	| .issues[] | .file as $file
	| to_entries[] | select(.value | type == "array") | .key as $kind
	| .value[]
	| "\($kind) | \($file) | \(
		if type == "array" then map(.name) | join(",")
		elif .namespace then "\(.namespace).\(.name)"
		else .name end)"
' "$raw" >"$current" || { echo "FAIL could not read knip output"; head -20 "$raw"; exit 2; }
sort -o "$current" "$current"

if [ "${1:-}" = "--update" ]; then
	cp "$current" "$baseline"
	echo "baseline written: $(wc -l <"$baseline" | tr -d ' ') known findings"
	exit 0
fi

[ -f "$baseline" ] || { echo "FAIL $baseline is missing"; exit 2; }
status=0
new="$(comm -13 <(sort "$baseline") "$current")"
stale="$(comm -23 <(sort "$baseline") "$current")"
if [ -n "$new" ]; then
	echo "FAIL new dead code (kind | file | name): nothing outside the tests uses it."
	echo "$new"
	echo "Delete it or use it. Do not add it to $baseline."
	status=1
fi
if [ -n "$stale" ]; then
	echo "FAIL stale baseline entries; run frontend/scripts/deadcode-check.sh --update:"
	echo "$stale"
	status=1
fi
# Skipped while origin/main has no baseline (the change that introduces it).
if git show "origin/main:frontend/$baseline" >"$before" 2>/dev/null; then
	added="$(comm -13 <(sort "$before") <(sort "$baseline"))"
	if [ -n "$added" ]; then
		echo "FAIL the baseline may only shrink; these lines are not on origin/main:"
		echo "$added"
		status=1
	fi
fi

[ "$status" -eq 0 ] && echo "ok   dead code: $(wc -l <"$current" | tr -d ' ') known, none new"
exit "$status"
