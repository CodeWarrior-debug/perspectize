#!/bin/bash
# Test for worktrunk-guard.sh. Feeds command strings to the hook; it never runs `wt`.
#   bash .claude/hooks/test-worktrunk-guard.sh

HOOK="$(cd "$(dirname "$0")" && pwd)/worktrunk-guard.sh"
fail=0
run() { jq -n --arg cmd "$1" '{tool_input:{command:$cmd}}' | bash "$HOOK"; }
expect_allow() {
  out=$(run "$1")
  if [ -z "$out" ]; then echo "PASS allow: $1"; else echo "FAIL allow: $1 -> $out"; fail=1; fi
}
expect_deny() {
  out=$(run "$1")
  if echo "$out" | grep -q '"permissionDecision": "deny"'; then echo "PASS deny:  $1"; else echo "FAIL deny:  $1 -> ${out:-<no output>}"; fail=1; fi
}

expect_allow "wt new feature/x"
expect_allow "wt done feature/x"
expect_allow "wt done feature/fix-force-flag"
expect_allow "wt remove feature/x"
expect_allow "wt remove --foreground feature/Dark-mode"
expect_allow "wt switch feature/x"
expect_allow "wt list --full"
expect_allow "rm -f wt"
expect_allow "git commit -m \"block wt remove --force and --no-hooks\""

expect_deny "wt remove -D --no-hooks feature/x"
expect_deny "wt done feature/x --no-hooks"
expect_deny "wt step prune --no-hooks"
expect_deny "wt remove --force feature/x"
expect_deny "wt remove -f feature/x"
expect_deny "wt remove -Df feature/x"
expect_deny "wt done feature/x --force"
expect_deny "wt remove -D feature/x"
expect_deny "wt remove feature/x --force-delete --foreground"
expect_deny "wt -C /some/repo remove --force feature/x"
expect_deny "git status && wt remove --force feature/x"
expect_deny "NO_COLOR=1 /opt/homebrew/bin/wt remove --force feature/x"

exit $fail
