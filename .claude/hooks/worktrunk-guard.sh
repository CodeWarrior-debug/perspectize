#!/bin/bash
# PreToolUse hook (Bash) — denies Worktrunk flags that can destroy work:
#   --no-hooks   on any `wt` command: skips the pushed-to-origin check in .config/wt.toml
#   --force, -f  on `wt remove` / `wt done`: discards uncommitted and untracked files
#   --force-delete, -D  on `wt remove`: deletes an unmerged branch. Worktrunk reads .config/wt.toml
#                from the current worktree, so on a branch without that file the pushed check never
#                runs. `wt done` is the way in: it only exists where the check does.
#
# Matching is anchored on command position, like worktree-guard.sh, so a commit message that
# mentions `wt remove --force` does not fire. It is a guard rail, not a sandbox: `bash -c '...'`
# or a script can still pass these flags. Allows everything when jq is missing.
# Test: bash .claude/hooks/test-worktrunk-guard.sh

input=$(cat)
command -v jq >/dev/null 2>&1 || exit 0
command=$(echo "$input" | jq -r '.tool_input.command // empty')

case "$command" in
  *wt*) ;;
  *) exit 0 ;;
esac

bad=""
segments=$(echo "$command" | sed -E 's/&&|\|\||[;|&]/\
/g')
while IFS= read -r seg; do
  # Command position only, after optional VAR=value prefixes: `wt ...` or `/path/to/wt ...`
  echo "$seg" | grep -qE '^[[:space:]]*([A-Za-z_][A-Za-z0-9_]*=[^[:space:]]*[[:space:]]+)*([^[:space:]]*/)?wt[[:space:]]' || continue
  if echo "$seg" | grep -qE '[[:space:]]--no-hooks([[:space:]=]|$)'; then
    bad="--no-hooks"; break
  fi
  if echo "$seg" | grep -qE '[[:space:]](remove|done)([[:space:]]|$)' \
     && echo "$seg" | grep -qE '[[:space:]](--force|-[A-Za-z]*f[A-Za-z]*)([[:space:]=]|$)'; then
    bad="--force"; break
  fi
  if echo "$seg" | grep -qE '[[:space:]]remove([[:space:]]|$)' \
     && echo "$seg" | grep -qE '[[:space:]](--force-delete|-[A-Za-z]*D[A-Za-z]*)([[:space:]=]|$)'; then
    bad="remove -D"; break
  fi
done <<< "$segments"

[ -z "$bad" ] && exit 0

reason="Blocked: wt $bad can delete work that exists nowhere else. Commit and push the branch, then run from the main checkout: wt done <branch>. If the files really should be thrown away, ask the human to run it. See .docs/WORKTRUNK_MIGRATION.md."

jq -n --arg reason "$reason" '{
  hookSpecificOutput: {
    hookEventName: "PreToolUse",
    permissionDecision: "deny",
    permissionDecisionReason: $reason
  }
}'
exit 0
