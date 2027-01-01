#!/usr/bin/env bash
# Dead-code gate: a function is live only with a non-test caller (CODING_STANDARDS.md -> Dead code).
#
#   deadcode-check.sh            fail on a finding not in .deadcode-baseline.txt, and on a baseline
#                                entry that no longer occurs
#   deadcode-check.sh --update   rewrite the baseline from the current code
#
# A finding is keyed on file | function (no line number, so edits above it don't re-surface it).
# The baseline may only shrink: the check also fails if it has a line that origin/main's does not.
# deadcode is pinned by the `tool` directive in go.mod, runs without -test and skips generated files.
set -u
export LC_ALL=C
cd "$(dirname "$0")/.." || exit 2
baseline=.deadcode-baseline.txt

raw="$(mktemp)"
current="$(mktemp)"
before="$(mktemp)"
trap 'rm -f "$raw" "$current" "$before"' EXIT

# DEADCODE_OUTPUT: a file holding the tool's output, for the tests. A failed or unreadable run must
# stop here: comparing a partial result with the baseline could report ok.
if [ -n "${DEADCODE_OUTPUT:-}" ]; then
	cp "$DEADCODE_OUTPUT" "$raw" || exit 2
else
	go tool deadcode ./... >"$raw" || { echo "FAIL deadcode did not run"; exit 2; }
fi
sed -E 's/^(.+):[0-9]+:[0-9]+: unreachable func: (.+)$/\1 | \2/' "$raw" | sort >"$current"
if grep -qvE '^[^|]+ \| [^ ]+$' "$current"; then
	echo "FAIL unexpected deadcode output:"
	cat "$raw"
	exit 2
fi

# .deadcode-allow.txt: "file | func | reason" for functions that only tests call on purpose (test
# seams and test helpers). An entry without a reason, or that is no longer a finding, fails.
allow=.deadcode-allow.txt
allowed="$(mktemp)"
trap 'rm -f "$raw" "$current" "$before" "$allowed"' EXIT
if [ -f "$allow" ]; then
	if grep -vE '^(#.*)?$' "$allow" | grep -qvE '^[^|]+ \| [^ |]+ \| [^ ].*$'; then
		echo "FAIL every line of $allow needs: file | func | reason"
		exit 2
	fi
	grep -vE '^(#.*)?$' "$allow" | sed -E 's/^([^|]+ \| [^ |]+) \| .*$/\1/' | sort >"$allowed"
fi
unused="$(comm -23 "$allowed" "$current")"
comm -23 "$current" "$allowed" >"$before"
cp "$before" "$current"

if [ "${1:-}" = "--update" ]; then
	cp "$current" "$baseline"
	echo "baseline written: $(wc -l <"$baseline" | tr -d ' ') known dead functions"
	exit 0
fi

[ -f "$baseline" ] || { echo "FAIL $baseline is missing"; exit 2; }
status=0
new="$(comm -13 <(sort "$baseline") "$current")"
stale="$(comm -23 <(sort "$baseline") "$current")"
if [ -n "$new" ]; then
	echo "FAIL new dead code (file | function): no non-test code calls it."
	echo "$new"
	echo "Delete it or call it. Do not add it to $baseline."
	status=1
fi
if [ -n "$stale" ]; then
	echo "FAIL stale baseline entries; run backend/scripts/deadcode-check.sh --update:"
	echo "$stale"
	status=1
fi
if [ -n "$unused" ]; then
	echo "FAIL $allow lists functions that are no longer findings; delete these lines:"
	echo "$unused"
	status=1
fi
# Skipped while origin/main has no baseline (the change that introduces it).
if git show "origin/main:backend/$baseline" >"$before" 2>/dev/null; then
	added="$(comm -13 <(sort "$before") <(sort "$baseline"))"
	if [ -n "$added" ]; then
		echo "FAIL the baseline may only shrink; these lines are not on origin/main:"
		echo "$added"
		status=1
	fi
fi

[ "$status" -eq 0 ] && echo "ok   dead code: $(wc -l <"$current" | tr -d ' ') known, none new"
exit "$status"
